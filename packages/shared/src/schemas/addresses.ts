import { z } from "zod";
import { normalizePhone } from "../identity";

/** States and union territories, as shown in the address forms. */
export const INDIAN_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
] as const;
export const IndianStateSchema = z.enum(INDIAN_STATES, { error: "Select a state" });
export type IndianState = z.infer<typeof IndianStateSchema>;

/** Indian PIN code: 6 digits, not starting with 0. */
export const PinSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, "Enter a 6-digit PIN code");

/** Indian mobile in any common format → E.164. */
export const IndianMobileSchema = z.string().transform((v, ctx) => {
  const phone = normalizePhone(v);
  if (!phone) {
    ctx.addIssue({ code: "custom", message: "Enter a 10-digit mobile number" });
    return z.NEVER;
  }
  return phone;
});

export const MAX_ADDRESSES = 10;

export const AddressLabelSchema = z.enum(["home", "work", "other"]);

const text = (max: number) => z.string().trim().min(1, "Required").max(max);

export const AddressInputSchema = z.object({
  label: AddressLabelSchema.default("home"),
  name: text(80),
  phone: IndianMobileSchema,
  /** Flat, house no., building. */
  line1: text(120),
  /** Area, street, landmark. */
  line2: text(160),
  city: text(60),
  state: IndianStateSchema,
  pin: PinSchema,
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
  /** Google place id when picked from search. */
  placeId: z.string().max(300).optional(),
  isDefault: z.boolean().optional(),
});
export type AddressInput = z.infer<typeof AddressInputSchema>;

/** PATCH /me/addresses/:id: any subset of the fields. */
export const AddressUpdateSchema = AddressInputSchema.partial();

export const AddressSchema = z.object({
  id: z.string(),
  label: AddressLabelSchema,
  name: z.string(),
  phone: z.string(),
  line1: z.string(),
  line2: z.string(),
  city: z.string(),
  state: z.string(),
  pin: z.string(),
  location: z.object({ lat: z.number(), lng: z.number() }).nullable(),
  placeId: z.string().nullable(),
  isDefault: z.boolean(),
});
export type Address = z.infer<typeof AddressSchema>;
