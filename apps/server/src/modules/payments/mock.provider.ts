import { randomBytes } from "node:crypto";
import { verifyHmacSha256 } from "../../common/http/raw-body";
import type {
  PaymentProvider,
  ProviderOrder,
  ProviderRefund,
  ProviderToken,
  RecurringCharge,
} from "./payment-provider";

/** Webhook secret the mock signs simulated events with (dev/tests only). */
export const MOCK_WEBHOOK_SECRET = "mock-webhook-secret-dev-only";

/**
 * Stand-in for Razorpay in dev/tests: orders and refunds succeed instantly,
 * no saved methods. `/v1/dev/payments/:id/{capture,fail}` simulates the
 * webhook (see DevPaymentsController).
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock" as const;
  readonly keyId = "rzp_test_mock";
  static readonly orders = new Map<string, ProviderOrder>();
  static readonly refunds: (ProviderRefund & { paymentId: string })[] = [];
  /** Tests: make the next createOrder / refund fail. */
  static failNext: { createOrder?: boolean; refund?: boolean } = {};
  static tokens = new Map<string, ProviderToken[]>();
  /** Tests: Razorpay answers "pending" for bank refunds; the webhook later says processed. */
  static refundStatus: "processed" | "pending" = "processed";

  async createOrder(input: { amountPaise: number }): Promise<ProviderOrder> {
    if (MockPaymentProvider.failNext.createOrder) {
      MockPaymentProvider.failNext.createOrder = false;
      throw new Error("Mock Razorpay is down");
    }
    const order = { id: `order_mock${randomBytes(6).toString("hex")}`, amountPaise: input.amountPaise };
    MockPaymentProvider.orders.set(order.id, order);
    return order;
  }

  /** Tests/dev: what a recurring (Refill) charge does. Captured instantly by default. */
  static recurringOutcome: "captured" | "pending" | "failed" = "captured";
  static readonly charges: { tokenId: string; amountPaise: number; razorpayOrderId: string }[] = [];

  async chargeRecurring(input: { tokenId: string; amountPaise: number }): Promise<RecurringCharge> {
    const razorpayOrderId = `order_mock${randomBytes(6).toString("hex")}`;
    MockPaymentProvider.orders.set(razorpayOrderId, { id: razorpayOrderId, amountPaise: input.amountPaise });
    MockPaymentProvider.charges.push({
      tokenId: input.tokenId,
      amountPaise: input.amountPaise,
      razorpayOrderId,
    });
    const outcome = MockPaymentProvider.recurringOutcome;
    return {
      razorpayOrderId,
      paymentId: outcome === "failed" ? null : `pay_mock${randomBytes(6).toString("hex")}`,
      status: outcome,
      ...(outcome === "failed" ? { error: "Mandate charge declined (simulated)" } : {}),
    };
  }

  async createCustomer(input: { contact: string }): Promise<{ id: string }> {
    return { id: `cust_mock${input.contact.replace(/\D/g, "").slice(-10)}` };
  }

  async listTokens(customerId: string): Promise<ProviderToken[]> {
    return MockPaymentProvider.tokens.get(customerId) ?? [];
  }

  async deleteToken(customerId: string, tokenId: string): Promise<void> {
    MockPaymentProvider.tokens.set(
      customerId,
      (MockPaymentProvider.tokens.get(customerId) ?? []).filter((t) => t.id !== tokenId),
    );
  }

  async refund(paymentId: string, amountPaise: number): Promise<ProviderRefund> {
    if (MockPaymentProvider.failNext.refund) {
      MockPaymentProvider.failNext.refund = false;
      throw new Error("Mock refund failed");
    }
    const refund = {
      id: `rfnd_mock${randomBytes(6).toString("hex")}`,
      status: MockPaymentProvider.refundStatus,
      amountPaise,
      paymentId,
    };
    MockPaymentProvider.refunds.push(refund);
    return refund;
  }

  verifyWebhook(raw: Buffer, signature: string | undefined): boolean {
    return verifyHmacSha256(raw, signature, MOCK_WEBHOOK_SECRET);
  }

  /** The mock is paid through the dev simulator, never by a Checkout signature. */
  verifyCheckout(): boolean {
    return false;
  }

  fetchPayment(): Promise<Record<string, unknown>> {
    return Promise.reject(new Error("The mock provider has no payments to fetch"));
  }

  capturePayment(): Promise<Record<string, unknown>> {
    return Promise.reject(new Error("The mock provider has no payments to capture"));
  }
}
