import { z } from "zod";
import { SkuSchema } from "./catalog";
import { RefillFrequencySchema } from "./cart";
import { QuoteSchema } from "./pricing";

export const REFILL_PLAN_STATUSES = ["active", "paused", "payment_failed", "cancelled"] as const;
export const RefillPlanStatusSchema = z.enum(REFILL_PLAN_STATUSES);
export type RefillPlanStatus = z.infer<typeof RefillPlanStatusSchema>;

export const REFILL_BOX_STATUSES = [
  "scheduled",
  "locked",
  "charging",
  "charged",
  "shipped",
  "delivered",
  "skipped",
  "failed",
  "cancelled",
] as const;
export const RefillBoxStatusSchema = z.enum(REFILL_BOX_STATUSES);
export type RefillBoxStatus = z.infer<typeof RefillBoxStatusSchema>;

export const SKIP_REASONS = ["enough_pairs", "travelling", "too_expensive", "other"] as const;
export const CANCEL_REASONS = ["enough_pairs", "too_expensive", "fit", "quality", "moving", "other"] as const;

/** Boxes lock (no more edits) this long before they ship. */
export const BOX_LOCK_DAYS = 3;
/** A box can be pushed back at most this far from its original date. */
export const MAX_DELAY_WEEKS = 8;
export const REFILL_MAX_PAIRS = 6;
export const REFILL_UPCOMING_BOXES = 3;

const pair = z.object({
  sku: z.string(),
  color: z.string(),
  colorName: z.string(),
  inseam: z.number().nullable(),
  size: z.string(),
});

export const RefillBoxViewSchema = z.object({
  id: z.string(),
  status: RefillBoxStatusSchema,
  /** `YYYY-MM-DD` (IST). */
  scheduledFor: z.string(),
  locksAt: z.string(),
  /** Can the customer still edit / skip / delay it? */
  editable: z.boolean(),
  skipReason: z.string().nullable(),
  delayedFrom: z.string().nullable(),
  orderId: z.string().nullable(),
  orderNumber: z.string().nullable(),
  /** The pairs (snapshot once locked, else the plan's current pairs). */
  items: z.array(pair),
  total: z.number().int().nullable(),
});
export type RefillBoxView = z.infer<typeof RefillBoxViewSchema>;

export const RefillPlanViewSchema = z.object({
  id: z.string(),
  status: RefillPlanStatusSchema,
  frequencyMonths: z.number().int(),
  /** One entry per pair. */
  items: z.array(pair),
  memberSince: z.string(),
  pausedUntil: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  shippingAddress: z.object({
    addressId: z.string().nullable(),
    name: z.string(),
    line1: z.string(),
    line2: z.string(),
    city: z.string(),
    state: z.string(),
    pin: z.string(),
    phone: z.string(),
  }),
  payment: z.object({ display: z.string(), status: z.string() }).nullable(),
  stats: z.object({ boxesDelivered: z.number().int(), savedPaise: z.number().int() }),
  /** Price of the next box at today's prices (Refill discount applied). */
  boxQuote: QuoteSchema,
  nextBox: RefillBoxViewSchema.nullable(),
  upcoming: z.array(RefillBoxViewSchema),
  past: z.array(RefillBoxViewSchema),
});
export type RefillPlanView = z.infer<typeof RefillPlanViewSchema>;

export const RefillNextBoxSchema = z.object({
  /** One SKU per pair, 1–6 pairs. */
  pairs: z
    .array(SkuSchema)
    .min(1, "Keep at least one pair")
    .max(REFILL_MAX_PAIRS, `Up to ${REFILL_MAX_PAIRS} pairs per box`),
});
export const RefillFrequencyUpdateSchema = z.object({ frequencyMonths: RefillFrequencySchema });
export const RefillSkipSchema = z.object({ reason: z.enum(SKIP_REASONS).default("other") });
export const RefillDelaySchema = z.object({ weeks: z.number().int().min(1).max(MAX_DELAY_WEEKS) });
export const RefillPauseSchema = z.object({ months: z.number().int().min(1).max(3) });
export const RefillCancelSchema = z.object({
  reason: z.enum(CANCEL_REASONS).default("other"),
  comment: z.string().trim().max(500).optional(),
});
export const RefillAddressSchema = z.object({ addressId: z.string().max(64) });
