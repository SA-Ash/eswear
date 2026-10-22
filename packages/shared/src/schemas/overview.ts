import { z } from "zod";
import { TipSchema } from "./content";
import { OrderSummarySchema } from "./orders";
import { RefillPlanStatusSchema } from "./refill";

/** Customer portal home (06), `GET /me/overview`. */
export const OverviewRefillSchema = z.object({
  planId: z.string(),
  status: RefillPlanStatusSchema,
  frequencyMonths: z.number().int(),
  /** `YYYY-MM-DD` (IST) of the next box, null when none is scheduled. */
  nextShipDate: z.string().nullable(),
  /** When the next box stops taking changes (ISO instant). */
  locksAt: z.string().nullable(),
  /** Whole days from today (IST) to the ship date. */
  daysToGo: z.number().int().nullable(),
  /** Pairs and price of the next box. */
  nextBox: z.object({ pairs: z.number().int(), total: z.number().int().nullable() }).nullable(),
  payment: z.object({ display: z.string(), status: z.string() }).nullable(),
  /** What the card may offer right now. */
  actions: z.object({
    editBox: z.boolean(),
    skip: z.boolean(),
    delay: z.boolean(),
    shipNow: z.boolean(),
    pause: z.boolean(),
    resume: z.boolean(),
    updatePayment: z.boolean(),
  }),
});
export type OverviewRefill = z.infer<typeof OverviewRefillSchema>;

/** Old pairs past this age get a "time to replace" nudge. */
export const DRAWER_REPLACE_MONTHS = 12;

export const OverviewSchema = z.object({
  firstName: z.string(),
  refill: OverviewRefillSchema.nullable(),
  /** "Your drawer". */
  drawer: z.object({
    /** Pairs delivered, less pairs returned. */
    pairsOwned: z.number().int(),
    /** Saved by the Refill Plan so far (paise). */
    savedOnPlan: z.number().int(),
    /** Delivered more than 12 months ago. */
    pairsOverAYear: z.number().int(),
    lastDeliveredAt: z.string().nullable(),
  }),
  recentOrders: z.array(OrderSummarySchema),
  tips: z.array(TipSchema),
});
export type Overview = z.infer<typeof OverviewSchema>;
