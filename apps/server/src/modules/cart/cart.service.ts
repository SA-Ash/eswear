import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type ClientSession, type Model, Types } from "mongoose";
import {
  type Cart,
  type CartItemInput,
  type CartQuery,
  DEFAULT_REFILL_FREQUENCY,
  ErrorCode,
  MAX_CART_LINES,
  type PurchaseType,
  type QuoteLineInput,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { CatalogService } from "../catalog/catalog.service";
import { InventoryService } from "../catalog/inventory.service";
import { PricingService } from "../pricing/pricing.service";
import { CartDoc, type CartItem, type CartRecord } from "./cart.schema";

export interface CheckoutLine extends QuoteLineInput {
  id: string;
  refillFrequencyMonths: number | null;
}

/** Same purchase (type, picks in any order, frequency) → one line. */
const lineKey = (i: { purchaseType: string; picks: string[]; refillFrequencyMonths?: number | null }) =>
  `${i.purchaseType}|${[...i.picks].sort().join(",")}|${i.refillFrequencyMonths ?? ""}`;

const skusOf = (item: CartItem) => item.picks.map((p) => p.sku);

/** Server cart for signed-in users (screen 04). Prices are never stored: every read re-quotes. */
@Injectable()
export class CartService {
  constructor(
    @InjectModel(CartDoc.name) private readonly carts: Model<CartDoc>,
    private readonly pricing: PricingService,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
  ) {}

  async get(userId: string, opts: CartQuery = {}): Promise<Cart> {
    const cart = await this.load(userId);
    const variants = await this.catalog.getVariants([...new Set(cart.items.flatMap(skusOf))]);
    const isAvailable = (i: CartItem) => skusOf(i).every((s) => variants.get(s)?.active);
    const usable = cart.items.filter(isAvailable);
    const hasRefill = usable.some((i) => i.purchaseType === "refill");
    const quote = await this.pricing.quote({
      userId,
      lines: usable.map(toQuoteLine),
      couponCode: cart.couponCode,
      delivery: opts.delivery,
      // COD isn't possible with Refill: price as prepaid (quote.codAllowed tells the UI).
      paymentMethod: opts.paymentMethod === "cod" && hasRefill ? "prepaid" : opts.paymentMethod,
      useStoreCredit: opts.useStoreCredit,
    });

    const warnings: Cart["warnings"] = cart.items
      .filter((i) => !isAvailable(i))
      .map((i) => ({
        itemId: i._id.toString(),
        sku: null,
        code: "unavailable",
        message: "This item is no longer available. Remove it to check out.",
      }));
    const stock = await this.inventory.availability([...new Set(usable.flatMap(skusOf))]);
    const demand = demandOf(usable);
    for (const i of usable) {
      for (const sku of new Set(skusOf(i))) {
        const available = Math.max(0, stock.get(sku)?.available ?? 0);
        if (available === 0) {
          warnings.push({
            itemId: i._id.toString(),
            sku,
            code: "out_of_stock",
            message: `${sizeColor(variants.get(sku))} is out of stock`,
          });
        } else if (demand.get(sku)! > available) {
          warnings.push({
            itemId: i._id.toString(),
            sku,
            code: "low_stock",
            message: `Only ${available} left of ${sizeColor(variants.get(sku))}`,
          });
        }
      }
    }
    return {
      items: cart.items.map((i) => ({
        id: i._id.toString(),
        purchaseType: i.purchaseType,
        picks: skusOf(i),
        qty: i.qty,
        refillFrequencyMonths: i.refillFrequencyMonths ?? null,
        addedAt: i.addedAt.toISOString(),
        available: isAvailable(i),
      })),
      couponCode: cart.couponCode ?? null,
      quote,
      warnings,
      count: cart.items.reduce((n, i) => n + i.qty, 0),
    };
  }

  async count(userId: string): Promise<number> {
    const cart = await this.carts.findOne({ userId: oid(userId) }, { "items.qty": 1 }).lean<CartRecord>();
    return (cart?.items ?? []).reduce((n, i) => n + i.qty, 0);
  }

  /** Adds an item (or more of an identical one). Validates the shape, availability and stock (soft check). */
  async addItem(userId: string, input: CartItemInput): Promise<Cart> {
    const item = {
      purchaseType: input.purchaseType,
      picks: input.picks,
      qty: input.qty ?? 1,
      refillFrequencyMonths:
        input.purchaseType === "refill"
          ? (input.refillFrequencyMonths ?? DEFAULT_REFILL_FREQUENCY)
          : undefined,
    };
    const productId = await this.validateShape(item.purchaseType, item.picks, item.qty);
    const cart = await this.load(userId);
    const same = cart.items.find((i) => lineKey({ ...i, picks: skusOf(i) }) === lineKey(item));
    const nextQty = (same?.qty ?? 0) + item.qty;
    if (nextQty > 10) throw limit("You can add up to 10 of the same item");
    if (!same && cart.items.length >= MAX_CART_LINES)
      throw limit(`Your cart can hold up to ${MAX_CART_LINES} items`);

    const after = same
      ? cart.items.map((i) => (i === same ? { ...i, qty: nextQty } : i))
      : [...cart.items, { picks: item.picks.map((sku) => ({ sku })), qty: item.qty } as CartItem];
    await this.assertStock(after);

    if (same) {
      await this.carts.updateOne(
        { userId: oid(userId), "items._id": same._id },
        { $inc: { "items.$.qty": item.qty } },
      );
    } else {
      await this.carts.updateOne(
        { userId: oid(userId) },
        {
          $push: {
            items: {
              _id: new Types.ObjectId(),
              productId: new Types.ObjectId(productId),
              purchaseType: item.purchaseType,
              refillFrequencyMonths: item.refillFrequencyMonths,
              qty: item.qty,
              picks: item.picks.map((sku) => ({ sku })),
              addedAt: new Date(),
            },
          },
        },
        { upsert: true },
      );
    }
    return this.get(userId);
  }

  async updateItem(
    userId: string,
    itemId: string,
    patch: { qty?: number; refillFrequencyMonths?: number; picks?: string[] },
  ): Promise<Cart> {
    const cart = await this.load(userId);
    const item = this.find(cart, itemId);
    if (patch.refillFrequencyMonths !== undefined && item.purchaseType !== "refill") {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        "Only Refill Plan items have a frequency",
        {
          refillFrequencyMonths: "Only Refill Plan items have a frequency",
        },
      );
    }
    const picks = patch.picks ?? skusOf(item);
    const qty = patch.qty ?? item.qty;
    if (patch.picks) {
      const productId = await this.validateShape(item.purchaseType, picks, qty);
      if (productId !== item.productId.toString()) {
        throw new AppException(
          ErrorCode.VALIDATION_FAILED,
          HttpStatus.BAD_REQUEST,
          "Pick pairs of the same style",
          { picks: "Same style only" },
        );
      }
    }
    const after = cart.items.map((i) =>
      i._id.equals(item._id) ? { ...i, qty, picks: picks.map((sku) => ({ sku })) } : i,
    );
    await this.assertStock(after);
    const $set: Record<string, unknown> = {
      "items.$.qty": qty,
      "items.$.picks": picks.map((sku) => ({ sku })),
    };
    if (patch.refillFrequencyMonths !== undefined)
      $set["items.$.refillFrequencyMonths"] = patch.refillFrequencyMonths;
    await this.carts.updateOne({ userId: oid(userId), "items._id": item._id }, { $set });
    return this.get(userId);
  }

  async removeItem(userId: string, itemId: string): Promise<Cart> {
    await this.takeItem(userId, itemId);
    return this.get(userId);
  }

  /** Removes and returns an item (move to wishlist). */
  async takeItem(userId: string, itemId: string): Promise<CartItem> {
    const _id = oidOrNotFound(itemId);
    const before = await this.carts
      .findOneAndUpdate({ userId: oid(userId), "items._id": _id }, { $pull: { items: { _id } } })
      .lean<CartRecord>();
    const item = before?.items.find((i) => i._id.equals(_id));
    if (!item) throw notFound();
    return item;
  }

  /** Applies a coupon after checking it against this cart (errors are shown under the field). */
  async setCoupon(userId: string, code: string): Promise<Cart> {
    const cart = await this.load(userId);
    if (!cart.items.length) {
      throw new AppException(
        ErrorCode.COUPON_NOT_APPLICABLE,
        HttpStatus.BAD_REQUEST,
        "Add something to your cart first",
        {
          couponCode: "Add something to your cart first",
        },
      );
    }
    const usable = await this.usableLines(cart);
    await this.pricing.quote({ userId, lines: usable, couponCode: code, strictCoupon: true });
    await this.carts.updateOne({ userId: oid(userId) }, { $set: { couponCode: code.toUpperCase() } });
    return this.get(userId);
  }

  async removeCoupon(userId: string): Promise<Cart> {
    await this.carts.updateOne({ userId: oid(userId) }, { $unset: { couponCode: 1 } });
    return this.get(userId);
  }

  /** Checkout (T12) reads the cart only through this; it re-quotes strictly itself. */
  async toCheckoutLines(
    userId: string,
  ): Promise<{ lines: CheckoutLine[]; couponCode: string | null; unavailable: string[] }> {
    const cart = await this.load(userId);
    const variants = await this.catalog.getVariants([...new Set(cart.items.flatMap(skusOf))]);
    const unavailable = cart.items
      .filter((i) => !skusOf(i).every((s) => variants.get(s)?.active))
      .map((i) => i._id.toString());
    return {
      lines: cart.items
        .filter((i) => !unavailable.includes(i._id.toString()))
        .map((i) => ({
          ...toQuoteLine(i),
          id: i._id.toString(),
          refillFrequencyMonths: i.refillFrequencyMonths ?? null,
        })),
      couponCode: cart.couponCode ?? null,
      unavailable,
    };
  }

  /** Empties the cart inside the payment transaction (T12). */
  async clear(session: ClientSession, userId: string): Promise<void> {
    await this.carts.updateOne(
      { userId: oid(userId) },
      { $set: { items: [] }, $unset: { couponCode: 1 } },
      { session },
    );
  }

  private async load(userId: string): Promise<CartRecord> {
    return (await this.carts
      .findOneAndUpdate(
        { userId: oid(userId) },
        { $setOnInsert: { items: [] } },
        { upsert: true, returnDocument: "after" },
      )
      .lean<CartRecord>())!;
  }

  private async usableLines(cart: CartRecord): Promise<QuoteLineInput[]> {
    const variants = await this.catalog.getVariants([...new Set(cart.items.flatMap(skusOf))]);
    return cart.items.filter((i) => skusOf(i).every((s) => variants.get(s)?.active)).map(toQuoteLine);
  }

  private find(cart: CartRecord, itemId: string): CartItem {
    const _id = oidOrNotFound(itemId);
    const item = cart.items.find((i) => i._id.equals(_id));
    if (!item) throw notFound();
    return item;
  }

  /** Prices the line alone: throws for unknown/discontinued SKUs and wrong shapes. Returns its product id. */
  private async validateShape(purchaseType: PurchaseType, picks: string[], qty: number): Promise<string> {
    const q = await this.pricing.quote({ lines: [{ purchaseType, picks, qty }] });
    const line = q.lines[0]!;
    // A 3-pack is one pair of each colour in one size; anything else is bought as singles.
    if (purchaseType === "pack3") {
      const colors = new Set(line.picks.map((p) => p.color));
      const sizes = new Set(line.picks.map((p) => p.size));
      if (colors.size !== line.picks.length || sizes.size !== 1) {
        const message = "A 3-pack has one pair of each colour, all in one size";
        throw new AppException(ErrorCode.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message, {
          picks: message,
        });
      }
    }
    return line.productId;
  }

  /** Soft check (checkout makes the real reservation): the cart can't ask for more than is available. */
  private async assertStock(items: Pick<CartItem, "picks" | "qty">[]): Promise<void> {
    const demand = demandOf(items);
    const stock = await this.inventory.availability([...demand.keys()]);
    const short: Record<string, string> = {};
    for (const [sku, want] of demand) {
      const available = Math.max(0, stock.get(sku)?.available ?? 0);
      if (want > available) short[sku] = available === 0 ? "Out of stock" : `Only ${available} left`;
    }
    if (Object.keys(short).length) {
      throw new AppException(
        ErrorCode.OUT_OF_STOCK,
        HttpStatus.CONFLICT,
        "Not enough stock for that quantity",
        short,
      );
    }
  }
}

function toQuoteLine(i: CartItem): QuoteLineInput {
  return { id: i._id.toString(), purchaseType: i.purchaseType, picks: skusOf(i), qty: i.qty };
}

/** Units wanted per SKU across the cart (a 3-pack of Black M wants 3 × qty). */
function demandOf(items: Pick<CartItem, "picks" | "qty">[]): Map<string, number> {
  const demand = new Map<string, number>();
  for (const i of items) for (const { sku } of i.picks) demand.set(sku, (demand.get(sku) ?? 0) + i.qty);
  return demand;
}

const sizeColor = (v?: { colorName: string; size: string; name: string }) =>
  v ? `${v.name} ${v.colorName} ${v.size}` : "this item";

const oid = (id: string) => new Types.ObjectId(id);
function oidOrNotFound(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) throw notFound();
  return new Types.ObjectId(id);
}
const notFound = () =>
  new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "That item isn't in your cart");
const limit = (message: string) => new AppException(ErrorCode.CART_LIMIT, HttpStatus.CONFLICT, message);
