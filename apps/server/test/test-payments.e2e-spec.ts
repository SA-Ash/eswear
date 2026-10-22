import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { PaymentDoc } from "../src/modules/payments/payment.schema";
import { model, seed } from "./support/catalog";
import { checkoutBody, placeOrder } from "./support/checkout";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { signedInClient } from "./support/users";

const BLK = briefSku(5, "black", "M");

describe("Test payments & Checkout signature verification", () => {
  let t: TestApp;
  let worker: TestingModule;
  let n = 0;
  const shopper = () => signedInClient(t, `tp${++n}@example.com`);

  beforeAll(async () => {
    await useTestEnv({ EMAIL_PROVIDER: "memory", SMS_PROVIDER: "memory", WHATSAPP_PROVIDER: "memory" });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });

  it("a test payment opens the simulator and confirms the order", async () => {
    const c = await shopper();
    await c.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    const res = await placeOrder(c, { ...checkoutBody({ paymentMethod: "card" }), testPayment: true }).expect(
      201,
    );
    expect(res.body.payment).toMatchObject({ provider: "mock", keyId: "rzp_test_mock" });
    const p = await model<PaymentDoc>(t.moduleRef, PaymentDoc.name)
      .findOne({ razorpayOrderId: res.body.payment.razorpayOrderId })
      .lean();
    expect(p!.provider).toBe("mock");
    await c.post(`/dev/payments/${res.body.payment.razorpayOrderId}/capture`, { method: "card" }).expect(200);
    await waitFor(async () =>
      ["paid", "processing"].includes((await c.get(`/checkout/${res.body.orderId}/status`)).body.status),
    );
  });

  it("/payments/verify refuses a bad signature and someone else's payment", async () => {
    const c = await shopper();
    await c.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    const res = await placeOrder(c, checkoutBody({ paymentMethod: "card" })).expect(201);
    const body = {
      razorpayOrderId: res.body.payment.razorpayOrderId,
      razorpayPaymentId: "pay_fake",
      razorpaySignature: "deadbeef",
    };
    expect((await c.post("/payments/verify", body).expect(200)).body).toEqual({ verified: false });
    const other = await shopper();
    expect((await other.post("/payments/verify", body).expect(200)).body).toEqual({ verified: false });
    await c.post("/payments/verify", { razorpayOrderId: "x" }).expect(400);
    expect((await c.get(`/checkout/${res.body.orderId}/status`)).body.status).toBe("pending_payment");
  });
});
