import { z } from "zod";
import { PurchaseTypeSchema, SkuSchema } from "./catalog";

/**
 * Pricing rules from docs/decisions.md §1 (all amounts paise, GST inclusive).
 * Delivery fees are "Default assumed" there: confirm before launch.
 */
export const PRICING_RULES = {
  /** One-time 3-pack: 10% off the sale price. */
  pack3Percent: 10,
  /** Refill Plan (1 pair or a 3-pack box): 15% off the sale price. Doesn't stack with the 3-pack discount. */
  refillPercent: 15,
  /** Standard delivery is free when items total (after coupon) reaches this. */
  freeDeliveryMinPaise: 99_900,
  standardDeliveryPaise: 7_900,
  expressDeliveryPaise: 9_900,
  codFeePaise: 4_900,
} as const;

export const DeliveryMethodSchema = z.enum(["standard", "express"]);
export type DeliveryMethod = z.infer<typeof DeliveryMethodSchema>;

export const PaymentMethodSchema = z.enum(["prepaid", "cod"]);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

/** One thing being bought: 1 pair, a 3-pack (3 picks, colours may differ), or a Refill box (1 or 3 picks). */
export const QuoteLineInputSchema = z.object({
  /** Caller's id for the line (cart item id), echoed back. */
  id: z.string().max(64).optional(),
  purchaseType: PurchaseTypeSchema,
  picks: z.array(SkuSchema).min(1).max(3),
  qty: z.number().int().min(1).max(20),
});
export type QuoteLineInput = z.infer<typeof QuoteLineInputSchema>;

const money = z.number().int();

export const QuoteLineSchema = z.object({
  id: z.string().nullable(),
  purchaseType: PurchaseTypeSchema,
  qty: z.number().int(),
  /** Pairs per unit (1 or 3). */
  pairs: z.number().int(),
  title: z.string(),
  /** "Black, Graphite, Navy · 5\" · M". */
  detail: z.string(),
  productId: z.string(),
  slug: z.string(),
  picks: z.array(
    z.object({
      sku: z.string(),
      color: z.string(),
      colorName: z.string(),
      size: z.string(),
      inseam: z.number().nullable(),
    }),
  ),
  /** Per unit (one pair / pack / box). */
  unit: z.object({ mrp: money, saleOff: money, planOff: money, price: money }),
  /** × qty. */
  mrp: money,
  saleOff: money,
  planOff: money,
  /** mrp − saleOff − planOff. */
  itemsTotal: money,
  /** This line's share of the coupon. */
  couponOff: money,
  /** itemsTotal − couponOff. */
  total: money,
  salePercent: z.number(),
  planPercent: z.number(),
  /** "40% OFF", "40% OFF + 15% REFILL", "40% OFF + 10% 3-PACK", or null. */
  badge: z.string().nullable(),
  gst: z.object({ hsn: z.string(), ratePercent: z.number(), taxable: money, tax: money }),
});
export type QuoteLine = z.infer<typeof QuoteLineSchema>;

export const QuoteRowSchema = z.object({
  key: z.enum(["mrp", "sale", "refill", "pack3", "coupon", "delivery", "cod", "store_credit"]),
  label: z.string(),
  /** Negative for discounts. */
  amount: money,
  formatted: z.string(),
});

export const QuoteSchema = z.object({
  lines: z.array(QuoteLineSchema),
  /** Cart summary rows in display order (screens 04/04b). Delivery is listed separately on the screens but included here. */
  rows: z.array(QuoteRowSchema),
  totals: z.object({
    mrp: money,
    saleOff: money,
    refillOff: money,
    pack3Off: money,
    itemsTotal: money,
    couponOff: money,
    delivery: money,
    codFee: money,
    storeCredit: money,
    total: money,
    youSave: money,
    youSavePercent: z.number(),
    gst: z.object({ taxable: money, tax: money }),
  }),
  coupon: z.object({ code: z.string(), label: z.string(), discount: money }).nullable(),
  /** Why the requested coupon wasn't applied (cart shows it under the field). */
  couponError: z.object({ code: z.string(), message: z.string() }).nullable(),
  delivery: z.object({
    method: DeliveryMethodSchema,
    fee: money,
    free: z.boolean(),
    /** Still needed for free standard delivery (0 when already free). */
    toFreeDelivery: money,
  }),
  paymentMethod: PaymentMethodSchema,
  /** False when a Refill item is in the cart. */
  codAllowed: z.boolean(),
  storeCreditBalance: money,
});
export type Quote = z.infer<typeof QuoteSchema>;

export const PricingPreviewQuerySchema = z.object({ sku: SkuSchema });

export const PriceOptionSchema = z.object({
  purchaseType: PurchaseTypeSchema,
  pairs: z.number().int(),
  mrp: money,
  price: money,
  /** Per pair, for "₹764/pair". */
  pricePerPair: money,
  youSave: money,
  youSavePercent: z.number(),
  badge: z.string().nullable(),
});

/** Product page price box: every way this SKU can be bought, priced right now. */
export const PricingPreviewSchema = z.object({
  sku: z.string(),
  sale: z.object({ percentOff: z.number(), endsAt: z.string() }).nullable(),
  options: z.array(PriceOptionSchema),
});

export const StoreCreditEntrySchema = z.object({
  id: z.string(),
  delta: money,
  reason: z.enum(["refund", "goodwill", "redeemed", "reversal"]),
  orderId: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
});

export const StoreCreditSchema = z.object({
  balance: money,
  formatted: z.string(),
  entries: z.array(StoreCreditEntrySchema),
});

export const CouponCodeSchema = z
  .string()
  .trim()
  .min(3)
  .max(32)
  .transform((v) => v.toUpperCase());

/** POST /pricing/quote: price any set of lines (guest carts, reorder previews). */
export const QuoteRequestSchema = z.object({
  lines: z.array(QuoteLineInputSchema).max(20),
  couponCode: CouponCodeSchema.optional(),
  delivery: DeliveryMethodSchema.optional(),
  paymentMethod: PaymentMethodSchema.optional(),
  useStoreCredit: z.boolean().optional(),
});
export type PricingPreview = z.infer<typeof PricingPreviewSchema>;
export type PriceOption = z.infer<typeof PriceOptionSchema>;
export type StoreCredit = z.infer<typeof StoreCreditSchema>;
export type QuoteRequest = z.input<typeof QuoteRequestSchema>;
