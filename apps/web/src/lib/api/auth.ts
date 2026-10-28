import type { AuthResponse, Me } from "@eswear/shared";
import { api } from "./client";

// Typed wrappers for /v1/auth/* and /v1/me (apps/server/src/modules/auth).
// Errors reject with ApiError; see `code` for the reason.

export type { AuthResponse, Me };
export type OtpPurpose = "signup" | "reset" | "login";
export type OtpChannel = "sms" | "whatsapp";

export type OtpSent = {
  /** Normalized address the code went to (+919876543210 or a lower-cased email). */
  sentTo: string;
  channel: "email" | OtpChannel;
  expiresInSec: number;
  resendInSec: number;
};

export type FlowToken = { token: string; expiresInSec: number };

/** Signed in: verify an email / mobile number the account doesn't have yet (checkout). */
export const contactApi = {
  sendOtp: (target: string, via?: OtpChannel) =>
    api.post<OtpSent>("/me/contact/otp", { target, via }).then((r) => r.data),
  verify: (target: string, code: string) =>
    api.post<Me>("/me/contact/verify", { target, code }).then((r) => r.data),
  /** MSG91 OTP Widget: the access token for the number just verified. */
  msg91: (accessToken: string) => api.post<Me>("/me/contact/msg91", { accessToken }).then((r) => r.data),
};

export const authApi = {
  /** Sends a 6-digit code. `target` is an email or mobile number as typed. */
  sendOtp: (purpose: OtpPurpose, target: string, via?: OtpChannel) =>
    api.post<OtpSent>("/auth/otp/send", { purpose, target, via }).then((r) => r.data),

  /** Checks the code; the token is for `signup` or `resetPassword`. */
  verifyOtp: (purpose: OtpPurpose, target: string, code: string) =>
    api.post<FlowToken>("/auth/otp/verify", { purpose, target, code }).then((r) => r.data),

  signup: (body: { signupToken: string; password?: string; firstName?: string; lastName?: string; keepLoggedIn?: boolean }) =>
    api.post<AuthResponse>("/auth/signup", body).then((r) => r.data),

  /** MSG91 OTP Widget: logs in (or signs up, `isNew`) the number MSG91 verified. */
  msg91: (accessToken: string, keepLoggedIn = true) =>
    api.post<AuthResponse>("/auth/msg91", { accessToken, keepLoggedIn }).then((r) => r.data),

  /** Passwordless: the code from sendOtp("login", …). */
  loginWithOtp: (target: string, code: string, keepLoggedIn: boolean) =>
    api.post<AuthResponse>("/auth/login/otp", { target, code, keepLoggedIn }).then((r) => r.data),

  login: (identifier: string, password: string, keepLoggedIn: boolean) =>
    api.post<AuthResponse>("/auth/login", { identifier, password, keepLoggedIn }).then((r) => r.data),

  /** `idToken` from Google Identity Services. */
  google: (idToken: string, keepLoggedIn = true) =>
    api.post<AuthResponse>("/auth/google", { idToken, keepLoggedIn }).then((r) => r.data),

  forgotPassword: (target: string, via?: OtpChannel) =>
    api.post<OtpSent>("/auth/password/forgot", { target, via }).then((r) => r.data),

  /** Sets the new password; every device is logged out (log in again after). */
  resetPassword: (resetToken: string, password: string) =>
    api.post<void>("/auth/password/reset", { resetToken, password }).then(() => undefined),

  logout: () => api.post<void>("/auth/logout").then(() => undefined),

  me: () => api.get<Me>("/me").then((r) => r.data),
};
