export type Channel = "email" | "sms" | "whatsapp";

/** Where to deliver. Phones are E.164 (`+919876543210`). */
export interface Recipient {
  email?: string;
  phone?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

export interface SmsMessage {
  /** E.164 phone. */
  to: string;
  /** Plain text (used by console/memory providers and for logs). */
  text: string;
  /** DLT-approved template / MSG91 flow id. */
  templateId?: string;
  /** Template variables, e.g. `{ otp: "482917" }`. */
  vars: Record<string, string>;
}

export interface WhatsAppMessage {
  /** E.164 phone. */
  to: string;
  text: string;
  /** Approved WhatsApp template name. */
  template: string;
  language: string;
  /** Body parameters in order ({{1}}, {{2}} …). */
  params: string[];
}

export interface ProviderResult {
  /** Provider's message / request id, for support lookups. */
  providerRef?: string;
}
