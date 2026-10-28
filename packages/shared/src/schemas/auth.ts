import { z } from "zod";
import { normalizeEmail, normalizePhone } from "../identity";
import { FitSchema, NotificationPrefsSchema } from "./users";

/** Password rules from the sign-up screen (A4): 8+ chars, an uppercase letter, a number. */
export const PasswordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(128, "Use at most 128 characters")
  .regex(/[A-Z]/, "Add an uppercase letter")
  .regex(/\d/, "Add a number");

/** `contact`: verifying an email / mobile number added to a signed-in account (checkout). */
export const OtpPurposeSchema = z.enum(["signup", "reset", "contact", "login"]);
export type OtpPurpose = z.infer<typeof OtpPurposeSchema>;

/** Email address or Indian mobile number, as typed. */
const target = z.string().trim().min(3).max(254);

export const OtpSendSchema = z.object({
  purpose: OtpPurposeSchema,
  target,
  /** For phones: `whatsapp` for the "Send on WhatsApp" link. Default SMS. */
  via: z.enum(["sms", "whatsapp"]).optional(),
});
export type OtpSendInput = z.infer<typeof OtpSendSchema>;

export const OtpSendResponseSchema = z.object({
  /** Normalized target the code went to (E.164 phone or lower-cased email). */
  sentTo: z.string(),
  channel: z.enum(["email", "sms", "whatsapp"]),
  expiresInSec: z.number().int(),
  /** Seconds until another code can be requested for this target. */
  resendInSec: z.number().int(),
});

export const OtpVerifySchema = z.object({
  purpose: OtpPurposeSchema,
  target,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
});

/** Signed in: add a missing email or mobile number to the account (POST /me/contact/otp, /me/contact/verify). */
export const ContactOtpSendSchema = z.object({ target, via: z.enum(["sms", "whatsapp"]).optional() });
export const ContactVerifySchema = z.object({
  target,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
});

export const OtpVerifyResponseSchema = z.object({
  /** Pass to POST /auth/signup (purpose signup) or /auth/password/reset (purpose reset). */
  token: z.string(),
  expiresInSec: z.number().int(),
});

export const SignupSchema = z.object({
  signupToken: z.string().min(10).max(4096),
  /** Optional: accounts can be passwordless (sign in with a code, POST /auth/login/otp). */
  password: PasswordSchema.optional(),
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  keepLoggedIn: z.boolean().default(true),
});

export const LoginSchema = z.object({
  /** Email or mobile number. */
  identifier: target,
  password: z.string().min(1, "Enter your password").max(128),
  keepLoggedIn: z.boolean().default(true),
});

/** Passwordless log in: the code sent by POST /auth/otp/send with purpose "login". */
export const LoginOtpSchema = z.object({
  target,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
  keepLoggedIn: z.boolean().default(true),
});

/** MSG91 OTP Widget: the access token the widget returns once the code is right. */
export const Msg91LoginSchema = z.object({
  accessToken: z.string().min(10).max(4096),
  keepLoggedIn: z.boolean().default(true),
});
export const Msg91ContactSchema = z.object({ accessToken: z.string().min(10).max(4096) });

export const GoogleLoginSchema = z.object({
  idToken: z.string().min(10).max(8192),
  keepLoggedIn: z.boolean().default(true),
});

export const ForgotPasswordSchema = z.object({
  target,
  via: z.enum(["sms", "whatsapp"]).optional(),
});

export const ResetPasswordSchema = z.object({
  resetToken: z.string().min(10).max(4096),
  password: PasswordSchema,
});

/** The signed-in user, for the header (name, initials) and account pages. */
export const MeSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  emailVerified: z.boolean(),
  phoneVerified: z.boolean(),
  firstName: z.string(),
  lastName: z.string(),
  initials: z.string(),
  hasPassword: z.boolean(),
  hasGoogle: z.boolean(),
  /** `YYYY-MM-DD`. */
  dob: z.string().nullable(),
  /** Short-lived signed URL of the processed avatar. */
  avatarUrl: z.string().nullable(),
  fit: FitSchema,
  notificationPrefs: NotificationPrefsSchema,
  /** Store credit balance in paise (T09). */
  storeCreditPaise: z.number().int(),
});
export type Me = z.infer<typeof MeSchema>;

export const AuthResponseSchema = z.object({
  user: MeSchema,
  /** True when this request created the account (show onboarding A5/A6). */
  isNew: z.boolean(),
  /** Suggested names for the "What should we call you?" step. */
  namePrefill: z.object({ firstName: z.string(), lastName: z.string() }),
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

/** Parses a typed email or phone. */
export function parseTarget(input: string): { kind: "email" | "phone"; value: string } | null {
  const email = input.includes("@") ? normalizeEmail(input) : null;
  if (email) return { kind: "email", value: email };
  const phone = normalizePhone(input);
  return phone ? { kind: "phone", value: phone } : null;
}

/** POST /me/password. `currentPassword` is required when the account has one. */
export const ChangePasswordSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  newPassword: PasswordSchema,
});
