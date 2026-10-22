import { createTransport, type Transporter } from "nodemailer";
import type { EmailMessage, ProviderResult } from "../notification.types";
import { type EmailProvider, ProviderError } from "./providers";

/** Any SMTP server. Locally this is Mailpit (smtp://localhost:1025, UI on :8025). */
export class SmtpEmailProvider implements EmailProvider {
  readonly name = "smtp";
  private readonly transport: Transporter;

  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transport = createTransport(url);
  }

  async send(message: EmailMessage): Promise<ProviderResult> {
    try {
      const info = await this.transport.sendMail({ from: this.from, ...message });
      return { providerRef: info.messageId };
    } catch (err) {
      throw new ProviderError(`SMTP send failed: ${(err as Error).message}`);
    }
  }
}
