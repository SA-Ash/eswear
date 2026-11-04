import type { NotificationPrefKey } from "@eswear/shared";
import type { AppConfig } from "../../../config/app-config";

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
  /** Where the customer's reply goes (e.g. the team inbox). */
  replyTo?: string;
}

/**
 * A notification template defines every channel it can go out on.
 * SMS needs a DLT-approved template id (India); WhatsApp needs an approved
 * template name. Add the ids/names to config when they're approved.
 */
export interface NotificationTemplate<D> {
  category: "transactional" | "marketing";
  /**
   * The `users.notificationPrefs` switch that can turn this message off
   * (e.g. Refill reminders → `refillReminders`). Omit for messages that
   * always send (OTPs, order updates). Ignored for `critical` sends.
   */
  preference?: NotificationPrefKey;
  email?: (data: D) => EmailContent;
  sms?: {
    text: (data: D) => string;
    templateId: (cfg: AppConfig) => string | undefined;
    vars: (data: D) => Record<string, string>;
  };
  whatsapp?: {
    template: string;
    language: string;
    text: (data: D) => string;
    params: (data: D) => string[];
  };
  /** If SMS fails, try WhatsApp right away (OTPs). */
  smsFallback?: "whatsapp";
}
