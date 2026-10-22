import { createHmac, randomUUID } from "node:crypto";
import type { CheckoutRequest } from "@eswear/shared";
import { MOCK_WEBHOOK_SECRET } from "../../src/modules/payments/mock.provider";
import type { TestApp } from "./create-test-app";
import type { Client } from "./users";

export const HOME = {
  label: "home" as const,
  name: "Marcus Kade",
  phone: "9876543210",
  line1: "FNO 303, Fortune Greenview",
  line2: "Military Dairy Farm Rd",
  city: "Hyderabad",
  state: "Telangana" as const,
  pin: "500010",
};

export const checkoutBody = (over: Partial<CheckoutRequest> = {}): CheckoutRequest => ({
  address: HOME,
  contact: { email: "marcus@example.com", phone: "9876543210" },
  delivery: "standard",
  paymentMethod: "upi",
  ...over,
});

/** POST /checkout with a fresh (or given) Idempotency-Key. */
export const placeOrder = (c: Client, body: CheckoutRequest = checkoutBody(), key: string = randomUUID()) =>
  c.post("/checkout", body).set("Idempotency-Key", key);

/** Sends a Razorpay webhook signed like Razorpay (mock secret). */
export function razorpayWebhook(
  t: TestApp,
  event: string,
  entity: Record<string, unknown>,
  eventId = `evt_${randomUUID()}`,
) {
  const raw = JSON.stringify({
    event,
    payload: { [event.startsWith("refund") ? "refund" : "payment"]: { entity } },
  });
  const signature = createHmac("sha256", MOCK_WEBHOOK_SECRET).update(raw).digest("hex");
  return t
    .http()
    .post("/v1/webhooks/razorpay")
    .set("Content-Type", "application/json")
    .set("X-Razorpay-Signature", signature)
    .set("X-Razorpay-Event-Id", eventId)
    .send(raw);
}

export const captured = (razorpayOrderId: string, amount: number, over: Record<string, unknown> = {}) => ({
  id: `pay_${randomUUID().slice(0, 12)}`,
  order_id: razorpayOrderId,
  amount,
  method: "upi",
  status: "captured",
  vpa: "marcus@okhdfc",
  ...over,
});
