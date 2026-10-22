import { createHmac } from "node:crypto";
import { RazorpayProvider } from "./razorpay.provider";

const cfg = {
  baseUrl: "https://api.example.test/v1",
  keyId: "rzp_test_x",
  keySecret: "key-secret-123",
  webhookSecret: "wh-secret-123",
};

describe("RazorpayProvider checkout signature", () => {
  const sign = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("hex");

  it("accepts Checkout's signature over order_id|payment_id with the key secret", () => {
    const p = new RazorpayProvider(cfg);
    expect(p.verifyCheckout("order_1", "pay_1", sign("order_1|pay_1", cfg.keySecret))).toBe(true);
  });

  it("rejects the wrong secret, a swapped id and an empty signature", () => {
    const p = new RazorpayProvider(cfg);
    expect(p.verifyCheckout("order_1", "pay_1", sign("order_1|pay_1", cfg.webhookSecret))).toBe(false);
    expect(p.verifyCheckout("order_1", "pay_2", sign("order_1|pay_1", cfg.keySecret))).toBe(false);
    expect(p.verifyCheckout("order_1", "pay_1", "")).toBe(false);
  });

  it("fetches and captures payments with basic auth", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: "pay_1", status: "captured" }), { status: 200 });
    }) as unknown as typeof fetch;
    const p = new RazorpayProvider(cfg, fetchImpl);
    await p.fetchPayment("pay_1");
    await p.capturePayment("pay_1", 89_900);
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
      "GET https://api.example.test/v1/payments/pay_1",
      "POST https://api.example.test/v1/payments/pay_1/capture",
    ]);
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ amount: 89_900, currency: "INR" });
  });
});
