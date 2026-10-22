import { z } from "zod";
import { PinSchema } from "./addresses";
import { DeliveryMethodSchema } from "./pricing";

export const PinQuerySchema = z.object({ pin: PinSchema });

export const DeliveryOptionSchema = z.object({
  method: DeliveryMethodSchema,
  /** Fee in paise for this cart (checkout) or the base fee (public check). */
  fee: z.number().int(),
  /** Standard only: free from this items total (public check); null otherwise. */
  freeOverPaise: z.number().int().nullable(),
  /** IST calendar dates, `YYYY-MM-DD`. */
  etaFrom: z.string(),
  etaTo: z.string(),
  /** Screen 04b format: "Oct 25 – Oct 27" or "Oct 24". */
  etaLabel: z.string(),
  codAvailable: z.boolean(),
});
export type DeliveryOption = z.infer<typeof DeliveryOptionSchema>;

/** GET /shipping/serviceability and GET /checkout/delivery-options. */
export const ServiceabilitySchema = z.object({
  pin: z.string(),
  serviceable: z.boolean(),
  codAvailable: z.boolean(),
  /** Empty when the PIN isn't serviceable. */
  options: z.array(DeliveryOptionSchema),
  message: z.string().nullable(),
});
export type Serviceability = z.infer<typeof ServiceabilitySchema>;
