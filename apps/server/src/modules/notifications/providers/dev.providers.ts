import { Logger } from "@nestjs/common";
import type { EmailMessage, ProviderResult, SmsMessage, WhatsAppMessage } from "../notification.types";
import {
  type EmailProvider,
  maskPhone,
  ProviderError,
  type SmsProvider,
  type WhatsAppProvider,
} from "./providers";

/** Development: prints SMS / WhatsApp messages to the worker log instead of sending them. */
export class ConsoleSmsProvider implements SmsProvider {
  readonly name = "console";
  private readonly logger = new Logger("SMS (console)");

  async send(message: SmsMessage): Promise<ProviderResult> {
    this.logger.log(`→ ${maskPhone(message.to)}: ${message.text}`);
    return { providerRef: `console-${Date.now()}` };
  }
}

export class ConsoleWhatsAppProvider implements WhatsAppProvider {
  readonly name = "console";
  private readonly logger = new Logger("WhatsApp (console)");

  async send(message: WhatsAppMessage): Promise<ProviderResult> {
    this.logger.log(`→ ${maskPhone(message.to)} [${message.template}]: ${message.text}`);
    return { providerRef: `console-${Date.now()}` };
  }
}

type Sent =
  | { channel: "email"; message: EmailMessage }
  | { channel: "sms"; message: SmsMessage }
  | { channel: "whatsapp"; message: WhatsAppMessage };

/**
 * Tests: records every message in a process-wide inbox (shared by the API and
 * worker running in one test process) and can be told to fail.
 */
export const MemoryInbox = {
  sent: [] as Sent[],
  /** Number of upcoming sends that should fail, per channel. */
  failNext: { email: 0, sms: 0, whatsapp: 0 },
  reset() {
    this.sent = [];
    this.failNext = { email: 0, sms: 0, whatsapp: 0 };
  },
  /** Latest message sent to an email address or phone. */
  lastTo(address: string): Sent | undefined {
    return [...this.sent].reverse().find((s) => s.message.to === address);
  },
};

function record(entry: Sent): ProviderResult {
  if (MemoryInbox.failNext[entry.channel] > 0) {
    MemoryInbox.failNext[entry.channel] -= 1;
    throw new ProviderError(`memory ${entry.channel} provider: simulated failure`);
  }
  MemoryInbox.sent.push(entry);
  return { providerRef: `memory-${MemoryInbox.sent.length}` };
}

export class MemoryEmailProvider implements EmailProvider {
  readonly name = "memory";
  async send(message: EmailMessage) {
    return record({ channel: "email", message });
  }
}

export class MemorySmsProvider implements SmsProvider {
  readonly name = "memory";
  async send(message: SmsMessage) {
    return record({ channel: "sms", message });
  }
}

export class MemoryWhatsAppProvider implements WhatsAppProvider {
  readonly name = "memory";
  async send(message: WhatsAppMessage) {
    return record({ channel: "whatsapp", message });
  }
}
