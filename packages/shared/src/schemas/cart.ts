import { z } from "zod";
import { PurchaseTypeSchema, SkuSchema, StockStateSchema } from "./catalog";
import { CouponCodeSchema, DeliveryMethodSchema, PaymentMethodSchema, QuoteSchema } from "./pricing";

export const REFILL_FREQUENCIES = [2, 3, 4, 6] as const;
export const RefillFrequencySchema = z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(6)]);
export const DEFAULT_REFILL_FREQUENCY = 4;

export const MAX_CART_LINES = 20;
export const MAX_LINE_QTY = 10;

export const CartItemInputSchema = z
  .object({
    purchaseType: PurchaseTypeSchema,
    /** 1 SKU, or 3 for a 3-pack / 3-pair Refill box (colours may differ, same style). */
    picks: z.array(SkuSchema).min(1).max(3),
    qty: z.number().int().min(1).max(MAX_LINE_QTY).default(1),
    /** Refill only (months between boxes). Defaults to 4. */
    refillFrequencyMonths: RefillFrequencySchema.optional(),
  })
  .refine((v) => v.purchaseType === "refill" || v.refillFrequencyMonths === undefined, {
    path: ["refillFrequencyMonths"],
    message: "Only Refill Plan items have a frequency",
  });
export type CartItemInput = z.infer<typeof CartItemInputSchema>;

export const CartItemUpdateSchema = z.object({
  qty: z.number().int().min(1).max(MAX_LINE_QTY).optional(),
  refillFrequencyMonths: RefillFrequencySchema.optional(),
  picks: z.array(SkuSchema).min(1).max(3).optional(),
});

export const CartCouponSchema = z.object({ code: CouponCodeSchema });

export const CartWarningSchema = z.object({
  itemId: z.string(),
  sku: z.string().nullable(),
  code: z.enum(["unavailable", "out_of_stock", "low_stock"]),
  message: z.string(),
});

export const CartItemSchema = z.object({
  id: z.string(),
  purchaseType: PurchaseTypeSchema,
  picks: z.array(z.string()),
  qty: z.number().int(),
  refillFrequencyMonths: z.number().int().nullable(),
  addedAt: z.string(),
  /** False when a pick was discontinued (it's left out of the quote). */
  available: z.boolean(),
});

/** GET /cart: items, a live quote (lines carry the item `id`), stock warnings. */
export const CartSchema = z.object({
  items: z.array(CartItemSchema),
  couponCode: z.string().nullable(),
  quote: QuoteSchema,
  warnings: z.array(CartWarningSchema),
  /** Pairs/pieces for the header badge (Σ qty). */
  count: z.number().int(),
});
export type Cart = z.infer<typeof CartSchema>;

export const CartCountSchema = z.object({ count: z.number().int() });

// ── Wishlist ──

export const WishlistAddSchema = z.object({ sku: SkuSchema });
export const WishlistNotifySchema = z.object({ enabled: z.boolean().default(true) });

export const WishlistItemSchema = z.object({
  id: z.string(),
  sku: z.string(),
  productId: z.string(),
  slug: z.string(),
  name: z.string(),
  color: z.string(),
  colorName: z.string(),
  size: z.string(),
  inseam: z.number().nullable(),
  stock: StockStateSchema,
  /** Only when `stock` is `low` ("Only 9 left"). */
  left: z.number().int().nullable(),
  /** Only when out of stock and a date is known ("Out of stock · back Nov 6"), `YYYY-MM-DD`. */
  restockEta: z.string().nullable(),
  notifyOnRestock: z.boolean(),
  addedAt: z.string(),
  /** One-time price now (null if the item was discontinued). */
  price: z
    .object({
      mrp: z.number().int(),
      price: z.number().int(),
      youSave: z.number().int(),
      badge: z.string().nullable(),
    })
    .nullable(),
});

export const WishlistSchema = z.object({ items: z.array(WishlistItemSchema) });

export const AddAllToCartResultSchema = z.object({
  added: z.array(z.string()),
  skipped: z.array(
    z.object({ id: z.string(), reason: z.enum(["out_of_stock", "unavailable", "cart_full"]) }),
  ),
  cartCount: z.number().int(),
});

export const WishlistShareSchema = z.object({ token: z.string(), path: z.string() });

export const SharedWishlistSchema = z.object({
  ownerName: z.string(),
  items: z.array(WishlistItemSchema.omit({ id: true, notifyOnRestock: true, addedAt: true })),
});

/** GET /cart options: checkout asks for its delivery speed and payment method. COD with Refill falls back to prepaid. */
export const CartQuerySchema = z.object({
  delivery: DeliveryMethodSchema.optional(),
  paymentMethod: PaymentMethodSchema.optional(),
  useStoreCredit: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});
export type CartQuery = z.infer<typeof CartQuerySchema>;

export type CartItemView = z.infer<typeof CartItemSchema>;
export type WishlistItemView = z.infer<typeof WishlistItemSchema>;
export type AddAllToCartResult = z.infer<typeof AddAllToCartResultSchema>;
export type WishlistShare = z.infer<typeof WishlistShareSchema>;
export type SharedWishlist = z.infer<typeof SharedWishlistSchema>;
