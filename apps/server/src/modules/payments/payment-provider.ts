/** A Razorpay order (what Checkout pays). */
export interface ProviderOrder {
  id: string;
  amountPaise: number;
}

export interface ProviderToken {
  id: string;
  method: string;
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  vpa: string | null;
}

export interface RecurringCharge {
  razorpayOrderId: string;
  paymentId: string | null;
  status: "captured" | "pending" | "failed";
  error?: string;
}

export interface ProviderRefund {
  id: string;
  status: "pending" | "processed" | "failed";
  amountPaise: number;
}

/** Razorpay in staging/production, a mock in dev/tests. Amounts are paise. */
export interface PaymentProvider {
  readonly name: "razorpay" | "mock";
  /** Public key id for Checkout. */
  readonly keyId: string;
  /**
   * `recurring`: the first payment also registers a token (card e-mandate /
   * UPI AutoPay) we can charge later without the customer (Refill, T15–T16).
   */
  createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
    recurring?: { customerId: string; maxAmountPaise: number };
  }): Promise<ProviderOrder>;
  /** Charges a saved token. `captured` / `failed` may come back at once, or later by webhook (`pending`). */
  chargeRecurring(input: {
    customerId: string;
    tokenId: string;
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
    email: string | null;
    contact: string;
  }): Promise<RecurringCharge>;
  /** Returns the existing customer when one exists for the contact. */
  createCustomer(input: { name: string; email?: string; contact: string }): Promise<{ id: string }>;
  listTokens(customerId: string): Promise<ProviderToken[]>;
  deleteToken(customerId: string, tokenId: string): Promise<void>;
  refund(paymentId: string, amountPaise: number, notes: Record<string, string>): Promise<ProviderRefund>;
  /** Checks X-Razorpay-Signature over the raw webhook body. */
  verifyWebhook(raw: Buffer, signature: string | undefined): boolean;
  /**
   * Checks the `razorpay_signature` Checkout hands the browser on success:
   * HMAC-SHA256(`order_id|payment_id`, key secret). Lets an order be
   * confirmed without waiting for (or without) the webhook.
   */
  verifyCheckout(razorpayOrderId: string, razorpayPaymentId: string, signature: string): boolean;
  /** The payment entity (same shape as in webhooks). */
  fetchPayment(paymentId: string): Promise<Record<string, unknown>>;
  /** Captures an `authorized` payment (accounts without auto-capture). */
  capturePayment(paymentId: string, amountPaise: number): Promise<Record<string, unknown>>;
}

export const PAYMENT_PROVIDER = Symbol("PAYMENT_PROVIDER");

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = "PaymentProviderError";
  }
}
