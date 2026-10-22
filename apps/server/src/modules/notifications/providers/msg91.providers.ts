import type { ProviderResult, SmsMessage, WhatsAppMessage } from "../notification.types";
import { e164Digits, ProviderError, type SmsProvider, type WhatsAppProvider } from "./providers";

/*
 * MSG91 adapters. Payloads follow MSG91's v5 Flow (SMS) and WhatsApp outbound
 * template APIs. Check them against the samples in the MSG91 dashboard once
 * the account and DLT templates exist (docs/decisions.md §8).
 */

async function post(fetchImpl: typeof fetch, url: string, authKey: string, payload: unknown) {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { authkey: authKey, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    type?: string;
    message?: string;
    request_id?: string;
  };
  if (!res.ok || body.type === "error") {
    const retryable = res.status === 429 || res.status >= 500;
    throw new ProviderError(`MSG91 ${res.status}: ${body.message ?? res.statusText}`, retryable);
  }
  return body;
}

/** DLT SMS via MSG91 Flow API: template variables are sent per recipient. */
export class Msg91SmsProvider implements SmsProvider {
  readonly name = "msg91";

  constructor(
    private readonly authKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: SmsMessage): Promise<ProviderResult> {
    if (!message.templateId) throw new ProviderError("SMS template id missing (DLT)", false);
    const body = await post(this.fetchImpl, "https://control.msg91.com/api/v5/flow", this.authKey, {
      template_id: message.templateId,
      short_url: "0",
      recipients: [{ mobiles: e164Digits(message.to), ...message.vars }],
    });
    return { providerRef: body.request_id ?? body.message };
  }
}

/** WhatsApp template message via MSG91. */
export class Msg91WhatsAppProvider implements WhatsAppProvider {
  readonly name = "msg91";

  constructor(
    private readonly authKey: string,
    private readonly integratedNumber: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: WhatsAppMessage): Promise<ProviderResult> {
    const components: Record<string, { type: string; value: string }> = {};
    message.params.forEach((value, i) => (components[`body_${i + 1}`] = { type: "text", value }));
    const body = await post(
      this.fetchImpl,
      "https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/",
      this.authKey,
      {
        integrated_number: this.integratedNumber,
        content_type: "template",
        payload: {
          messaging_product: "whatsapp",
          type: "template",
          template: {
            name: message.template,
            language: { code: message.language, policy: "deterministic" },
            to_and_components: [{ to: [e164Digits(message.to)], components }],
          },
        },
      },
    );
    return { providerRef: body.request_id ?? body.message };
  }
}
