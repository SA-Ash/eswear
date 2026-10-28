import { z } from "zod";
import { normalizeEmail } from "../identity";

export const SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export const SizeSchema = z.enum(SIZES);
export type Size = z.infer<typeof SizeSchema>;

export const INSEAMS = [3, 5, 7] as const;
export const InseamSchema = z.union([z.literal(3), z.literal(5), z.literal(7)]);
export type Inseam = z.infer<typeof InseamSchema>;

/** Where he carries his phone (screen A5b) — drives exposure tips. */
export const PhoneCarrySchema = z.enum(["left", "right_front", "back"]);

export const FitSchema = z.object({
  size: SizeSchema.nullable(),
  inseam: InseamSchema.nullable(),
  phoneCarry: PhoneCarrySchema.nullable(),
});
export type Fit = z.infer<typeof FitSchema>;

/** PATCH /me/fit: send only what changes; `null` clears a field. */
export const FitUpdateSchema = FitSchema.partial();

export const NotificationPrefsSchema = z.object({
  refillReminders: z.boolean(),
  backInStock: z.boolean(),
  journal: z.boolean(),
});
export type NotificationPrefs = z.infer<typeof NotificationPrefsSchema>;
export type NotificationPrefKey = keyof NotificationPrefs;
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  refillReminders: true,
  backInStock: true,
  journal: false,
};

export const NotificationPrefsUpdateSchema = NotificationPrefsSchema.partial();

/** ISO date `YYYY-MM-DD`, a real day, and an adult (16+) born after 1900. */
export const DobSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return false;
    const age = (Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000);
    return d.getUTCFullYear() >= 1900 && age >= 16;
  }, "Enter a valid date of birth");

const name = z.string().trim().max(60);

/** PATCH /me/profile. `email` only for accounts without a verified email (phone sign-ups). */
export const ProfileUpdateSchema = z.object({
  firstName: name.min(1, "Required").optional(),
  lastName: name.optional(),
  dob: DobSchema.nullable().optional(),
  email: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const e = normalizeEmail(v);
      if (!e) ctx.addIssue({ code: "custom", message: "Enter a valid email address" });
      return e ?? v;
    })
    .optional(),
  /** Key from POST /uploads/presign (kind `avatar`) after the upload finished; `null` removes the photo. */
  avatarKey: z.string().max(300).nullable().optional(),
});
export type ProfileUpdate = z.infer<typeof ProfileUpdateSchema>;
