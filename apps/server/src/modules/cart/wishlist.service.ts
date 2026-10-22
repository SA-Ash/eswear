import { randomBytes } from "node:crypto";
import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type Model, Types } from "mongoose";
import { ErrorCode, stockState } from "@eswear/shared";
import { istDate } from "../../infra/clock/ist";
import { AppException } from "../../common/errors/app.exception";
import { CatalogService } from "../catalog/catalog.service";
import { InventoryService } from "../catalog/inventory.service";
import { PricingService } from "../pricing/pricing.service";
import { UsersService } from "../users/users.service";
import { WishlistItemDoc, type WishlistItemRecord, WishlistShare } from "./cart.schema";

export type WishlistView = Awaited<ReturnType<WishlistService["list"]>>[number];

/** Saved items (screen 03b): one per SKU per user. */
@Injectable()
export class WishlistService {
  constructor(
    @InjectModel(WishlistItemDoc.name) private readonly items: Model<WishlistItemDoc>,
    @InjectModel(WishlistShare.name) private readonly shares: Model<WishlistShare>,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
    private readonly pricing: PricingService,
    private readonly users: UsersService,
  ) {}

  async list(userId: string) {
    const rows = await this.items
      .find({ userId: oid(userId) })
      .sort({ addedAt: -1 })
      .lean<WishlistItemRecord[]>();
    return this.view(rows);
  }

  /** Idempotent: saving the same SKU again returns the existing item. */
  async add(userId: string, sku: string): Promise<{ item: WishlistView; created: boolean }> {
    const v = (await this.catalog.getVariants([sku])).get(sku);
    if (!v || !v.active) {
      throw new AppException(
        ErrorCode.VARIANT_UNAVAILABLE,
        HttpStatus.BAD_REQUEST,
        "This item is no longer available",
        { sku: "Unavailable" },
      );
    }
    const r = await this.items.updateOne(
      { userId: oid(userId), sku },
      {
        $setOnInsert: {
          productId: new Types.ObjectId(v.productId),
          notifyOnRestock: false,
          addedAt: new Date(),
        },
      },
      { upsert: true },
    );
    const row = await this.items.findOne({ userId: oid(userId), sku }).lean<WishlistItemRecord>();
    return { item: (await this.view([row!]))[0]!, created: r.upsertedCount === 1 };
  }

  async remove(userId: string, id: string): Promise<void> {
    const r = await this.items.deleteOne({ _id: oidOrNotFound(id), userId: oid(userId) });
    if (r.deletedCount === 0) throw notFound();
  }

  async get(userId: string, id: string): Promise<WishlistItemRecord> {
    const row = await this.items
      .findOne({ _id: oidOrNotFound(id), userId: oid(userId) })
      .lean<WishlistItemRecord>();
    if (!row) throw notFound();
    return row;
  }

  async setNotify(userId: string, id: string, enabled: boolean): Promise<WishlistView> {
    const row = await this.items
      .findOneAndUpdate(
        { _id: oidOrNotFound(id), userId: oid(userId) },
        { $set: { notifyOnRestock: enabled } },
        { returnDocument: "after" },
      )
      .lean<WishlistItemRecord>();
    if (!row) throw notFound();
    return (await this.view([row]))[0]!;
  }

  /** Users waiting for a SKU to come back (back-in-stock, T19). */
  async watchers(sku: string): Promise<string[]> {
    const rows = await this.items
      .find({ sku, notifyOnRestock: true }, { userId: 1 })
      .lean<WishlistItemRecord[]>();
    return rows.map((r) => r.userId.toString());
  }

  /** After the back-in-stock email: "Notify me" is one-shot. */
  async clearNotify(userId: string, sku: string): Promise<void> {
    await this.items.updateOne({ userId: oid(userId), sku }, { $set: { notifyOnRestock: false } });
  }

  /** One read-only link per user; asking again returns the same token. */
  async share(userId: string): Promise<{ token: string; path: string }> {
    const token = randomBytes(12).toString("base64url");
    await this.shares.updateOne({ userId: oid(userId) }, { $setOnInsert: { token } }, { upsert: true });
    const row = await this.shares.findOne({ userId: oid(userId) }).lean<WishlistShare>();
    return { token: row!.token, path: `/wishlists/shared/${row!.token}` };
  }

  async shared(token: string) {
    const share = await this.shares.findOne({ token }).lean<WishlistShare>();
    if (!share)
      throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "This wishlist link doesn't exist");
    const owner = await this.users.findById(share.userId.toString());
    const items = await this.list(share.userId.toString());
    return {
      // First name and initial only on a public page.
      ownerName: owner
        ? `${owner.firstName} ${owner.lastName ? `${owner.lastName[0]}.` : ""}`.trim() || "A SWEAR customer"
        : "A SWEAR customer",
      items: items.map(({ id: _id, notifyOnRestock: _n, addedAt: _a, ...rest }) => rest),
    };
  }

  private async view(rows: WishlistItemRecord[]) {
    const skus = rows.map((r) => r.sku);
    const [variants, stock] = await Promise.all([
      this.catalog.getVariants(skus),
      this.inventory.availability(skus),
    ]);
    const active = rows.filter((r) => variants.get(r.sku)?.active);
    const quote = active.length
      ? await this.pricing.quote({
          lines: active.map((r) => ({
            id: r._id.toString(),
            purchaseType: "single",
            picks: [r.sku],
            qty: 1,
          })),
        })
      : null;
    return rows.map((r) => {
      const v = variants.get(r.sku);
      const line = quote?.lines.find((l) => l.id === r._id.toString());
      const s = stock.get(r.sku);
      return {
        id: r._id.toString(),
        sku: r.sku,
        productId: r.productId.toString(),
        slug: v?.slug ?? "",
        name: v?.name ?? "Discontinued item",
        color: v?.color ?? "",
        colorName: v?.colorName ?? "",
        size: v?.size ?? "",
        inseam: v?.inseam ?? null,
        ...stockLabel(v?.active ? s : undefined),
        notifyOnRestock: r.notifyOnRestock,
        addedAt: r.addedAt.toISOString(),
        price: line
          ? {
              mrp: line.unit.mrp,
              price: line.unit.price,
              youSave: line.unit.mrp - line.unit.price,
              badge: line.badge,
            }
          : null,
      };
    });
  }
}

const oid = (id: string) => new Types.ObjectId(id);
function oidOrNotFound(id: string) {
  if (!Types.ObjectId.isValid(id)) throw notFound();
  return new Types.ObjectId(id);
}
const notFound = () =>
  new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "That item isn't in your wishlist");

/** "Only 9 left" / "Out of stock · back Nov 6" (T19). Discontinued items read as out of stock. */
function stockLabel(
  s: { available: number; lowStockThreshold: number; restockEta: Date | null } | undefined,
) {
  const stock = stockState(s?.available ?? 0, s?.lowStockThreshold);
  return {
    stock,
    left: stock === "low" ? s!.available : null,
    restockEta: stock === "out_of_stock" && s?.restockEta ? istDate(s.restockEta) : null,
  };
}
