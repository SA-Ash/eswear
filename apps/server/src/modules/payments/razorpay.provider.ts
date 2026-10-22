import { verifyHmacSha256 } from "../../common/http/raw-body";
import {
  type PaymentProvider,
  PaymentProviderError,
  type ProviderOrder,
  type ProviderRefund,
  type ProviderToken,
  type RecurringCharge,
} from "./payment-provider";

export interface RazorpayConfig {
  baseUrl: string;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

const RETRY_DELAYS_MS = [300, 900];

/**
 * Razorpay REST API (Orders, Customers, Tokens, Refunds) with basic auth.
 * Field names follow Razorpay's API docs; **verify in test mode** before
 * launch (decisions §8: account pending).
 */
export class RazorpayProvider implements PaymentProvider {
  readonly name = "razorpay" as const;
  readonly keyId: string;

  constructor(
    private readonly cfg: RazorpayConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  ) {
    this.keyId = cfg.keyId;
  }

  async createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
    recurring?: { customerId: string; maxAmountPaise: number };
  }): Promise<ProviderOrder> {
    const o = await this.request<{ id: string; amount: number }>("POST", "/orders", {
      amount: input.amountPaise,
      currency: "INR",
      receipt: input.receipt,
      notes: input.notes,
      ...(input.recurring
        ? {
            customer_id: input.recurring.customerId,
            // Registers a token we charge ourselves on each box date (decisions.md §4).
            token: {
              max_amount: input.recurring.maxAmountPaise,
              frequency: "as_presented",
              expire_at: Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600,
            },
          }
        : {}),
    });
    return { id: o.id, amountPaise: o.amount };
  }

  async chargeRecurring(input: {
    customerId: string;
    tokenId: string;
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
    email: string | null;
    contact: string;
  }): Promise<RecurringCharge> {
    const order = await this.request<{ id: string }>("POST", "/orders", {
      amount: input.amountPaise,
      currency: "INR",
      receipt: input.receipt,
      notes: input.notes,
      payment_capture: 1,
    });
    try {
      const p = await this.request<{ razorpay_payment_id?: string }>("POST", "/payments/create/recurring", {
        email: input.email ?? undefined,
        contact: input.contact,
        amount: input.amountPaise,
        currency: "INR",
        order_id: order.id,
        customer_id: input.customerId,
        token: input.tokenId,
        recurring: "1",
        notes: input.notes,
      });
      // The result (captured / failed) arrives by webhook.
      return { razorpayOrderId: order.id, paymentId: p.razorpay_payment_id ?? null, status: "pending" };
    } catch (err) {
      if (err instanceof PaymentProviderError && !err.retryable) {
        return { razorpayOrderId: order.id, paymentId: null, status: "failed", error: err.message };
      }
      throw err;
    }
  }

  async createCustomer(input: { name: string; email?: string; contact: string }): Promise<{ id: string }> {
    // fail_existing "0": return the existing customer for this contact instead of an error.
    const c = await this.request<{ id: string }>("POST", "/customers", {
      name: input.name.slice(0, 50),
      email: input.email,
      contact: input.contact,
      fail_existing: "0",
    });
    return { id: c.id };
  }

  async listTokens(customerId: string): Promise<ProviderToken[]> {
    const r = await this.request<{
      items?: {
        id: string;
        method: string;
        vpa?: { username?: string; handle?: string } | null;
        card?: { last4?: string; network?: string; expiry_month?: number; expiry_year?: number } | null;
      }[];
    }>("GET", `/customers/${encodeURIComponent(customerId)}/tokens`);
    return (r.items ?? []).map((t) => ({
      id: t.id,
      method: t.method,
      brand: t.card?.network ?? null,
      last4: t.card?.last4 ?? null,
      expMonth: t.card?.expiry_month ?? null,
      expYear: t.card?.expiry_year ?? null,
      vpa: t.vpa?.username && t.vpa.handle ? `${t.vpa.username}@${t.vpa.handle}` : null,
    }));
  }

  async deleteToken(customerId: string, tokenId: string): Promise<void> {
    await this.request(
      "DELETE",
      `/customers/${encodeURIComponent(customerId)}/tokens/${encodeURIComponent(tokenId)}`,
    );
  }

  async refund(
    paymentId: string,
    amountPaise: number,
    notes: Record<string, string>,
  ): Promise<ProviderRefund> {
    const r = await this.request<{ id: string; status: string; amount: number }>(
      "POST",
      `/payments/${encodeURIComponent(paymentId)}/refund`,
      {
        amount: amountPaise,
        speed: "normal",
        notes,
      },
    );
    return {
      id: r.id,
      status: r.status === "processed" ? "processed" : r.status === "failed" ? "failed" : "pending",
      amountPaise: r.amount,
    };
  }

  verifyWebhook(raw: Buffer, signature: string | undefined): boolean {
    return verifyHmacSha256(raw, signature, this.cfg.webhookSecret);
  }

  verifyCheckout(razorpayOrderId: string, razorpayPaymentId: string, signature: string): boolean {
    return verifyHmacSha256(`${razorpayOrderId}|${razorpayPaymentId}`, signature, this.cfg.keySecret);
  }

  fetchPayment(paymentId: string): Promise<Record<string, unknown>> {
    return this.request("GET", `/payments/${encodeURIComponent(paymentId)}`);
  }

  capturePayment(paymentId: string, amountPaise: number): Promise<Record<string, unknown>> {
    return this.request("POST", `/payments/${encodeURIComponent(paymentId)}/capture`, {
      amount: amountPaise,
      currency: "INR",
    });
  }

  private async request<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
    const auth = Buffer.from(`${this.cfg.keyId}:${this.cfg.keySecret}`).toString("base64");
    for (let retry = 0; ;) {
      let res: Response;
      try {
        res = await this.fetchImpl(`${this.cfg.baseUrl}${path}`, {
          method,
          headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (err) {
        if (retry < RETRY_DELAYS_MS.length) {
          await this.sleep(RETRY_DELAYS_MS[retry++]!);
          continue;
        }
        throw new PaymentProviderError(`Razorpay unreachable: ${(err as Error).message}`, true);
      }
      if ((res.status === 429 || res.status >= 500) && retry < RETRY_DELAYS_MS.length) {
        await this.sleep(RETRY_DELAYS_MS[retry++]!);
        continue;
      }
      const text = await res.text();
      let json: unknown = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = { error: { description: text.slice(0, 200) } };
      }
      if (!res.ok) {
        const desc =
          (json as { error?: { description?: string } }).error?.description ?? `HTTP ${res.status}`;
        throw new PaymentProviderError(
          `Razorpay ${method} ${path}: ${desc}`,
          res.status === 429 || res.status >= 500,
          res.status,
        );
      }
      return json as T;
    }
  }
}
