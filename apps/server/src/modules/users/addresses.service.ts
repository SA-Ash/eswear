import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type ClientSession, type Model, Types } from "mongoose";
import { type Address, type AddressInput, ErrorCode, MAX_ADDRESSES } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { User, type UserAddress } from "./user.schema";
import type { UserRecord } from "./users.service";

/** What an order stores: a copy, never a reference (the user may edit or delete the address later). */
export type AddressSnapshot = Omit<Address, "id" | "isDefault" | "label"> & {
  addressId: string;
  label: string;
};

/** Address book embedded in `users.addresses`. Exactly one default whenever the list isn't empty. */
@Injectable()
export class AddressesService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly tx: MongoTx,
  ) {}

  async list(userId: string): Promise<Address[]> {
    const u = await this.users.findById(userId, { addresses: 1 }).lean<Pick<UserRecord, "addresses">>();
    return sortDefaultFirst((u?.addresses ?? []).map(toAddress));
  }

  async create(userId: string, input: AddressInput): Promise<Address> {
    const id = new Types.ObjectId();
    await this.tx.run(async (session) => {
      const u = await this.users
        .findById(userId, { addresses: 1 })
        .session(session)
        .lean<Pick<UserRecord, "addresses">>();
      if (!u) throw notFound();
      if (u.addresses.length >= MAX_ADDRESSES) {
        throw new AppException(
          ErrorCode.CONFLICT,
          HttpStatus.CONFLICT,
          `You can save up to ${MAX_ADDRESSES} addresses. Delete one first.`,
        );
      }
      const isDefault = u.addresses.length === 0 || !!input.isDefault;
      if (isDefault)
        await this.users.updateOne(
          { _id: userId },
          { $set: { "addresses.$[].isDefault": false } },
          { session },
        );
      await this.users.updateOne(
        { _id: userId },
        { $push: { addresses: { ...clean(input), _id: id, isDefault } } },
        { session },
      );
    });
    return this.get(userId, id.toString());
  }

  async update(userId: string, addressId: string, patch: Partial<AddressInput>): Promise<Address> {
    const _id = objectId(addressId);
    await this.tx.run(async (session) => {
      const { isDefault, ...fields } = patch;
      const $set = Object.fromEntries(Object.entries(clean(fields)).map(([k, v]) => [`addresses.$.${k}`, v]));
      const $unset: Record<string, 1> = {};
      // Editing the text of a picked place makes its coordinates/place id stale.
      if (fields.line1 || fields.line2 || fields.pin || fields.city) {
        if (!fields.location) $unset["addresses.$.location"] = 1;
        if (!fields.placeId) $unset["addresses.$.placeId"] = 1;
      }
      const ops: Record<string, unknown> = {};
      if (Object.keys($set).length) ops.$set = $set;
      if (Object.keys($unset).length) ops.$unset = $unset;
      const filter = { _id: userId, "addresses._id": _id };
      const matched = Object.keys(ops).length
        ? (await this.users.updateOne(filter, ops, { session })).matchedCount
        : Number(!!(await this.users.exists(filter).session(session)));
      if (!matched) throw notFound();
      if (isDefault) await this.setDefaultIn(session, userId, _id);
    });
    return this.get(userId, addressId);
  }

  async remove(userId: string, addressId: string): Promise<void> {
    const _id = objectId(addressId);
    await this.tx.run(async (session) => {
      const before = await this.users
        .findOneAndUpdate(
          { _id: userId, "addresses._id": _id },
          { $pull: { addresses: { _id } } },
          { session },
        )
        .lean<Pick<UserRecord, "addresses">>();
      if (!before) throw notFound();
      const removed = before.addresses.find((a) => a._id.equals(_id));
      const rest = before.addresses.filter((a) => !a._id.equals(_id));
      // Deleting the default promotes the oldest remaining address.
      if (removed?.isDefault && rest[0]) await this.setDefaultIn(session, userId, rest[0]._id);
    });
  }

  async setDefault(userId: string, addressId: string): Promise<Address> {
    const _id = objectId(addressId);
    await this.tx.run(async (session) => {
      const exists = await this.users.exists({ _id: userId, "addresses._id": _id }).session(session);
      if (!exists) throw notFound();
      await this.setDefaultIn(session, userId, _id);
    });
    return this.get(userId, addressId);
  }

  /** The only way orders (T12) and Refill (T15) get a shipping address. */
  async getSnapshot(userId: string, addressId: string): Promise<AddressSnapshot> {
    const a = await this.get(userId, addressId);
    const { id, isDefault: _d, ...rest } = a;
    return { ...rest, addressId: id };
  }

  async getDefault(userId: string): Promise<Address | null> {
    return (await this.list(userId)).find((a) => a.isDefault) ?? null;
  }

  async get(userId: string, addressId: string): Promise<Address> {
    const _id = objectId(addressId);
    const u = await this.users
      .findOne({ _id: userId, "addresses._id": _id }, { "addresses.$": 1 })
      .lean<Pick<UserRecord, "addresses">>();
    const a = u?.addresses[0];
    if (!a) throw notFound();
    return toAddress(a);
  }

  private async setDefaultIn(session: ClientSession, userId: string, _id: Types.ObjectId) {
    await this.users.updateOne(
      { _id: userId },
      { $set: { "addresses.$[a].isDefault": true, "addresses.$[b].isDefault": false } },
      { session, arrayFilters: [{ "a._id": _id }, { "b._id": { $ne: _id } }] },
    );
  }
}

const notFound = () => new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Address not found");

function objectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw notFound();
  return new Types.ObjectId(id);
}

/** Drops undefined values so partial updates don't wipe fields. */
function clean<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function toAddress(a: UserAddress): Address {
  return {
    id: a._id.toString(),
    label: a.label,
    name: a.name,
    phone: a.phone,
    line1: a.line1,
    line2: a.line2,
    city: a.city,
    state: a.state,
    pin: a.pin,
    location: a.location ? { lat: a.location.lat, lng: a.location.lng } : null,
    placeId: a.placeId ?? null,
    isDefault: !!a.isDefault,
  };
}

const sortDefaultFirst = (list: Address[]) =>
  [...list].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
