import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type ClientSession, mongo, type Model, Types } from "mongoose";
import {
  DEFAULT_NOTIFICATION_PREFS,
  ErrorCode,
  type Fit,
  initialsOf,
  type Me,
  type NotificationPrefs,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { StorageService } from "../../infra/storage/storage.types";
import { User, type UserAddress, type UserDocument } from "./user.schema";

/** A user as read with `.lean()`. */
export type UserRecord = Omit<User, "addresses"> & { _id: Types.ObjectId; addresses: UserAddress[] };

const accountExists = () =>
  new AppException(
    ErrorCode.ACCOUNT_EXISTS,
    HttpStatus.CONFLICT,
    "An account already exists. Log in instead.",
  );

/** The only code that touches the `users` collection (addresses: AddressesService). */
@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly storage: StorageService,
  ) {}

  /** Deleted accounts (T20) read as missing: 401 on /me, refresh fails, no emails. */
  findById(id: string, session?: ClientSession) {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.users
      .findOne({ _id: new Types.ObjectId(id), deletedAt: { $exists: false } })
      .session(session ?? null)
      .lean<UserRecord>()
      .exec();
  }

  /** Like findById but 401 if the account is gone (deleted while logged in). */
  async getById(id: string): Promise<UserRecord> {
    const u = await this.findById(id);
    if (!u) throw new AppException(ErrorCode.UNAUTHORIZED, HttpStatus.UNAUTHORIZED, "Please log in again");
    return u;
  }

  findByEmail(email: string) {
    return this.users.findOne({ email }).lean<UserRecord>().exec();
  }

  findByPhone(phone: string) {
    return this.users.findOne({ phone }).lean<UserRecord>().exec();
  }

  findByGoogleId(googleId: string) {
    return this.users.findOne({ googleId }).lean<UserRecord>().exec();
  }

  /** Creates a user; a duplicate email/phone/googleId → 409 ACCOUNT_EXISTS. */
  async create(data: Partial<User>, session?: ClientSession): Promise<UserRecord> {
    try {
      const [doc] = (await this.users.create([data], { session })) as UserDocument[];
      return doc!.toObject() as unknown as UserRecord;
    } catch (err) {
      if (isDuplicate(err)) throw accountExists();
      throw err;
    }
  }

  async linkGoogle(userId: string, googleId: string, verifiedEmail?: string): Promise<UserRecord> {
    const update: Partial<User> = { googleId };
    if (verifiedEmail) update.emailVerifiedAt = new Date();
    return this.set(userId, update);
  }

  /** Sets a new password hash (callers also revoke the user's sessions). */
  async setPassword(userId: string, passwordHash: string): Promise<void> {
    await this.users.updateOne({ _id: userId }, { $set: { passwordHash } });
  }

  /**
   * Name / dob / email (only while the account has no verified email; the new
   * one is unverified until T-later adds email verification) / avatar.
   */
  async updateProfile(
    userId: string,
    patch: { firstName?: string; lastName?: string; dob?: string | null; email?: string },
  ): Promise<UserRecord> {
    const user = await this.getById(userId);
    const $set: Record<string, unknown> = {};
    const $unset: Record<string, 1> = {};
    if (patch.firstName !== undefined) $set.firstName = patch.firstName;
    if (patch.lastName !== undefined) $set.lastName = patch.lastName;
    if (patch.dob === null) $unset.dob = 1;
    else if (patch.dob !== undefined) $set.dob = patch.dob;
    if (patch.email !== undefined && patch.email !== user.email) {
      if (user.emailVerifiedAt) {
        throw new AppException(
          ErrorCode.VALIDATION_FAILED,
          HttpStatus.BAD_REQUEST,
          "Your email is verified and can't be changed here yet",
          { email: "Contact support to change a verified email" },
        );
      }
      $set.email = patch.email;
    }
    return this.update(userId, { $set, $unset });
  }

  /**
   * Phone sign-ups have no name until they check out: take it from the delivery
   * address ("Ravi Kumar" → Ravi / Kumar). Never overwrites a name already set.
   */
  async fillNameIfMissing(userId: string, fullName: string): Promise<void> {
    const [first, ...rest] = fullName.trim().split(/\s+/);
    if (!first) return;
    await this.users.updateOne(
      { _id: userId, $or: [{ firstName: { $exists: false } }, { firstName: "" }, { firstName: null }] },
      { $set: { firstName: first, ...(rest.length ? { lastName: rest.join(" ") } : {}) } },
    );
  }

  /** A verified email / mobile number added to the account (checkout contact OTP). Taken by someone else → 409. */
  async setVerifiedContact(userId: string, kind: "email" | "phone", value: string): Promise<UserRecord> {
    try {
      return await this.update(userId, {
        $set:
          kind === "email"
            ? { email: value, emailVerifiedAt: new Date() }
            : { phone: value, phoneVerifiedAt: new Date() },
      });
    } catch (err) {
      if (err instanceof AppException && err.code === ErrorCode.ACCOUNT_EXISTS) {
        const message = `This ${kind === "email" ? "email" : "mobile number"} is already used by another account`;
        throw new AppException(ErrorCode.ACCOUNT_EXISTS, HttpStatus.CONFLICT, message, { target: message });
      }
      throw err;
    }
  }

  async setAvatarKey(userId: string, avatarKey: string | null): Promise<{ previous?: string }> {
    const before = await this.users
      .findOneAndUpdate({ _id: userId }, avatarKey ? { $set: { avatarKey } } : { $unset: { avatarKey: 1 } })
      .lean<UserRecord>();
    return { previous: before?.avatarKey };
  }

  updateFit(userId: string, patch: Partial<Fit>): Promise<UserRecord> {
    const $set: Record<string, unknown> = {};
    const $unset: Record<string, 1> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) $unset[`fit.${k}`] = 1;
      else if (v !== undefined) $set[`fit.${k}`] = v;
    }
    return this.update(userId, { $set, $unset });
  }

  updateNotificationPrefs(userId: string, patch: Partial<NotificationPrefs>): Promise<UserRecord> {
    const $set = Object.fromEntries(
      Object.entries(patch)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [`notificationPrefs.${k}`, v]),
    );
    return this.update(userId, { $set });
  }

  async notificationPrefs(userId: string): Promise<NotificationPrefs> {
    const u = await this.users
      .findById(userId, { notificationPrefs: 1 })
      .lean<Pick<UserRecord, "notificationPrefs">>();
    return { ...DEFAULT_NOTIFICATION_PREFS, ...u?.notificationPrefs };
  }

  /**
   * Changes the cached store-credit balance (StoreCreditService only, with its
   * ledger entry in the same transaction). A debit never takes it below 0:
   * returns false instead.
   */
  async incStoreCredit(session: ClientSession, userId: string, deltaPaise: number): Promise<boolean> {
    const filter =
      deltaPaise < 0 ? { _id: userId, storeCreditPaise: { $gte: -deltaPaise } } : { _id: userId };
    const r = await this.users.updateOne(filter, { $inc: { storeCreditPaise: deltaPaise } }, { session });
    return r.modifiedCount === 1;
  }

  async savedTipIds(userId: string): Promise<string[]> {
    const u = await this.users.findById(userId, { savedTipIds: 1 }).lean<Pick<UserRecord, "savedTipIds">>();
    return (u?.savedTipIds ?? []).map(String);
  }

  async setTipSaved(userId: string, tipId: Types.ObjectId, saved: boolean): Promise<void> {
    await this.users.updateOne(
      { _id: userId },
      saved ? { $addToSet: { savedTipIds: tipId } } : { $pull: { savedTipIds: tipId } },
    );
  }

  async setRazorpayCustomerId(userId: string, customerId: string): Promise<void> {
    await this.users.updateOne({ _id: userId }, { $set: { razorpayCustomerId: customerId } });
  }

  async toMe(u: UserRecord): Promise<Me> {
    return {
      id: u._id.toString(),
      createdAt: (u.createdAt ?? new Date()).toISOString(),
      email: u.email ?? null,
      phone: u.phone ?? null,
      emailVerified: !!u.emailVerifiedAt,
      phoneVerified: !!u.phoneVerifiedAt,
      firstName: u.firstName ?? "",
      lastName: u.lastName ?? "",
      initials: initialsOf(u.firstName, u.lastName),
      hasPassword: !!u.passwordHash,
      hasGoogle: !!u.googleId,
      dob: u.dob ?? null,
      avatarUrl: u.avatarKey ? await this.storage.signedGetUrl(u.avatarKey) : null,
      fit: {
        size: u.fit?.size ?? null,
        inseam: u.fit?.inseam ?? null,
        phoneCarry: u.fit?.phoneCarry ?? null,
      },
      notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS, ...u.notificationPrefs },
      storeCreditPaise: u.storeCreditPaise ?? 0,
    };
  }

  private set(userId: string, $set: Partial<User>) {
    return this.update(userId, { $set });
  }

  private async update(
    userId: string,
    update: { $set?: Record<string, unknown>; $unset?: Record<string, 1> },
  ) {
    const ops: Record<string, unknown> = {};
    if (update.$set && Object.keys(update.$set).length) ops.$set = update.$set;
    if (update.$unset && Object.keys(update.$unset).length) ops.$unset = update.$unset;
    try {
      const u = await this.users
        .findByIdAndUpdate(userId, ops, { returnDocument: "after" })
        .lean<UserRecord>();
      if (!u) throw new AppException(ErrorCode.UNAUTHORIZED, HttpStatus.UNAUTHORIZED, "Please log in again");
      return u;
    } catch (err) {
      if (isDuplicate(err)) {
        throw new AppException(
          ErrorCode.ACCOUNT_EXISTS,
          HttpStatus.CONFLICT,
          "That email is already used by another account",
          {
            email: "Already used by another account",
          },
        );
      }
      throw err;
    }
  }
}

const isDuplicate = (err: unknown) => err instanceof mongo.MongoServerError && err.code === 11000;
