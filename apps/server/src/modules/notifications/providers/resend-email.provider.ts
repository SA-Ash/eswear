import type { EmailMessage, ProviderResult } from "../notification.types";
import { type EmailProvider, ProviderError } from "./providers";

/** Resend HTTP API (https://resend.com/docs/api-reference/emails/send-email). */
export class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: EmailMessage): Promise<ProviderResult> {
    const res = await this.fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      // 4xx (bad address, unverified domain) won't succeed on retry; 429/5xx might.
      const retryable = res.status === 429 || res.status >= 500;
      throw new ProviderError(`Resend ${res.status}: ${body.message ?? res.statusText}`, retryable);
    }
    return { providerRef: body.id };
  }
}
