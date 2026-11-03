import { emailLayout } from "./layout";
import type { NotificationTemplate } from "./template.types";

export interface OtpData {
  code: string;
  expiresInMinutes: number;
}

function otpTemplate(
  purpose:
    | "sign up"
    | "reset your password"
    | "verify this contact"
    | "log in"
    | "sign in to the SWEAR admin portal"
    | "confirm changing your admin portal email"
    | "confirm this as your admin portal email",
  heading: string,
): NotificationTemplate<OtpData> {
  const line = (d: OtpData) =>
    `${d.code} is your SWEAR code to ${purpose}. It expires in ${d.expiresInMinutes} minutes. Don't share it with anyone.`;
  return {
    category: "transactional",
    smsFallback: "whatsapp",
    email: (d) => ({
      subject: `${d.code} is your SWEAR code`,
      text: `${line(d)}\n\nIf you didn't ask for this, you can ignore this email.`,
      html: emailLayout({
        preheader: line(d),
        heading,
        bodyHtml: `<p style="margin:0 0 16px">Use this code to ${purpose}:</p>
<p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:8px">${d.code}</p>
<p style="margin:0;color:#6e6d68">It expires in ${d.expiresInMinutes} minutes. Never share it with anyone. If you didn't ask for this, you can ignore this email.</p>`,
      }),
    }),
    sms: {
      // One DLT-approved OTP template serves sign-up and reset ("##otp##").
      text: line,
      templateId: (cfg) => cfg.MSG91_OTP_TEMPLATE_ID,
      vars: (d) => ({ otp: d.code }),
    },
    whatsapp: {
      // WhatsApp "authentication" category template with one body parameter.
      template: "otp_code",
      language: "en",
      text: line,
      params: (d) => [d.code],
    },
  };
}

export const otpSignup = otpTemplate("sign up", "Your sign-up code");
export const otpReset = otpTemplate("reset your password", "Reset your password");
export const otpContact = otpTemplate("verify this contact", "Verify your contact");
export const otpLogin = otpTemplate("log in", "Your log-in code");
// Admin portal (email only). Anyone who gets one of these without asking should tell a super admin.
export const otpStaffLogin = otpTemplate("sign in to the SWEAR admin portal", "Admin portal sign-in code");
export const otpStaffEmailCurrent = otpTemplate(
  "confirm changing your admin portal email",
  "Confirm your email change",
);
export const otpStaffEmailNew = otpTemplate(
  "confirm this as your admin portal email",
  "Confirm your new email",
);
