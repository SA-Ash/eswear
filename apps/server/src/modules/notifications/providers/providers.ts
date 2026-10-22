import type { EmailMessage, ProviderResult, SmsMessage, WhatsAppMessage } from "../notification.types";

/** Only NotificationsService's processor calls providers. Everything else uses NotificationsService.send. */
export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<ProviderResult>;
}

export interface SmsProvider {
  readonly name: string;
  send(message: SmsMessage): Promise<ProviderResult>;
}

export interface WhatsAppProvider {
  readonly name: string;
  send(message: WhatsAppMessage): Promise<ProviderResult>;
}

export const EMAIL_PROVIDER = Symbol("EMAIL_PROVIDER");
export const SMS_PROVIDER = Symbol("SMS_PROVIDER");
export const WHATSAPP_PROVIDER = Symbol("WHATSAPP_PROVIDER");

/** Thrown for a provider error; `retryable: false` skips BullMQ retries (e.g. bad number). */
export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly retryable = true,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

/** `+919876543210` → `919876543210` (MSG91 wants digits only). */
export const e164Digits = (phone: string) => phone.replace(/^\+/, "");

/** `+919876543210` → `+91•••••43210` for logs. */
export const maskPhone = (phone: string) => phone.replace(/^(\+\d{2})\d+(\d{5})$/, "$1•••••$2");
