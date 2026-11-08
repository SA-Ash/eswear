import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { OutboxEventDoc } from "../src/infra/outbox/outbox-event.schema";
import { WebhookEventDoc } from "../src/infra/webhooks/webhook-event.schema";
import { InventoryItem, StockReservation } from "../src/modules/catalog/inventory.schema";
import { InventoryService } from "../src/modules/catalog/inventory.service";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { MockPaymentProvider } from "../src/modules/payments/mock.provider";
import { CouponRedemption } from "../src/modules/pricing/coupon.schema";
import { StoreCreditService } from "../src/modules/pricing/store-credit.service";
import { MongoTx } from "../src/infra/mongo/mongo-tx.service";
import { model, seed, setStock } from "./support/catalog";
import { captured, checkoutBody, placeOrder, razorpayWebhook } from "./support/checkout";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { type Client, signedInClient } from "./support/users";

const BLK = briefSku(5, "black", "M");
const GRA = briefSku(5, "graphite", "M");
const NVY = briefSku(5, "navy", "M");
/** Paid orders move on to `processing` as soon as T13 books the shipment. */
const PAID = ["paid", "processing"];
const rupees = (p: number) => p / 100;

describe("T12 checkout & payments", () => {
  let t: TestApp;
  let worker: TestingModule;
  let n = 0;
  const shopper = () => signedInClient(t, `buyer${++n}@example.com`);
  const stock = (sku: string) =>
    model<InventoryItem>(t.moduleRef, InventoryItem.name).findOne({ sku }).lean();
  const order = (id: string) => model<OrderDoc>(t.moduleRef, OrderDoc.name).findById(id).lean();
  const status = (c: Client, id: string) =>
    c
      .get(`/checkout/${id}/status`)
      .expect(200)
      .then((r) => r.body);
  const fill = async (c: Client, picks = [BLK], purchaseType = "single") =>
    c.post("/cart/items", { purchaseType, picks }).expect(201);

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
  beforeEach(() => MemoryInbox.reset());

  it("happy path: pending order holds stock → signed webhook → paid, stock committed, cart emptied", async () => {
    const c = await shopper();
    const sku = briefSku(3, "black", "S");
    await setStock(t.moduleRef, sku, 10);
    await fill(c, [sku]);
    const res = await placeOrder(c).expect(201);
    expect(res.body).toMatchObject({
      number: expect.stringMatching(/^ES-2\d{4}$/),
      status: "pending_payment",
      total: 97_800,
    });
    expect(res.body.payment).toMatchObject({
      provider: "mock",
      amount: 97_800,
      currency: "INR",
      method: "upi",
      prefill: { name: "Marcus Kade", contact: "+919876543210" },
    });
    expect(await stock(sku)).toMatchObject({ onHand: 10, reserved: 1, available: 9 });
    expect((await status(c, res.body.orderId)).paymentStatus).toBe("created");

    await razorpayWebhook(t, "payment.captured", captured(res.body.payment.razorpayOrderId, 97_800)).expect(
      200,
    );
    await waitFor(async () => PAID.includes((await status(c, res.body.orderId)).status));
    const after = await status(c, res.body.orderId);
    expect(after).toMatchObject({ paymentStatus: "captured", payment: null });
    expect(await stock(sku)).toMatchObject({ onHand: 9, reserved: 0, available: 9 });
    expect((await c.get("/cart/count")).body.count).toBe(0);
    const o = await order(res.body.orderId);
    expect(o).toMatchObject({
      payment: { status: "captured", display: "UPI · marcus@okhdfc" },
      shippingAddress: { pin: "500010", phone: "+919876543210" },
    });
    expect(o!.timeline.map((e) => e.status).slice(0, 2)).toEqual(["pending_payment", "paid"]);
    expect(o!.items[0]).toMatchObject({
      lineId: "L1",
      title: "Shielded Trunk",
      total: 89_900,
      picks: [{ sku }],
    });
    const paidEvents = await model<OutboxEventDoc>(t.moduleRef, OutboxEventDoc.name)
      .find({ type: "OrderPaid" })
      .lean();
    expect(paidEvents.map((e) => e.payload.orderId)).toContain(res.body.orderId);
  });

  it("a duplicate webhook is stored once and changes nothing", async () => {
    const c = await shopper();
    await fill(c);
    const res = await placeOrder(c).expect(201);
    const entity = captured(res.body.payment.razorpayOrderId, res.body.total);
    await razorpayWebhook(t, "payment.captured", entity, "evt_dup_1").expect(200);
    await razorpayWebhook(t, "payment.captured", entity, "evt_dup_1").expect(200);
    await waitFor(async () => PAID.includes((await status(c, res.body.orderId)).status));
    expect(
      await model<WebhookEventDoc>(t.moduleRef, WebhookEventDoc.name).countDocuments({
        eventId: "evt_dup_1",
      }),
    ).toBe(1);
    // A second delivery with a new event id (Razorpay retries) is idempotent too.
    await razorpayWebhook(t, "payment.captured", entity).expect(200);
    await new Promise((r) => setTimeout(r, 500));
    expect((await order(res.body.orderId))!.timeline.filter((e) => e.status === "paid")).toHaveLength(1);
  });

  it("rejects webhooks with a bad signature", async () => {
    await t
      .http()
      .post("/v1/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Signature", "deadbeef")
      .send(JSON.stringify({ event: "payment.captured" }))
      .expect(400);
  });

  it("double-clicking Pay (same Idempotency-Key) creates one order", async () => {
    const c = await shopper();
    await fill(c);
    const key = "double-click-key-1";
    const [a, b] = await Promise.all([
      placeOrder(c, checkoutBody(), key),
      placeOrder(c, checkoutBody(), key),
    ]);
    const ok = [a, b].filter((r) => r.status === 201);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const again = await placeOrder(c, checkoutBody(), key).expect(201);
    expect(new Set([...ok.map((r) => r.body.orderId), again.body.orderId]).size).toBe(1);
    expect(await model(t.moduleRef, OrderDoc.name).countDocuments({ idempotencyKey: key })).toBe(1);
    await placeOrder(c, checkoutBody({ delivery: "express" }), key).expect(422);
  });

  it("a failed payment can be retried on the same order", async () => {
    const c = await shopper();
    await fill(c);
    const res = await placeOrder(c).expect(201);
    const rzp = res.body.payment.razorpayOrderId;
    await c.post(`/dev/payments/${rzp}/fail`, {}).expect(200);
    await waitFor(async () => (await status(c, res.body.orderId)).paymentStatus === "failed");
    const failed = await status(c, res.body.orderId);
    expect(failed).toMatchObject({
      status: "pending_payment",
      failureReason: "Payment was declined by the bank (simulated)",
    });
    expect(failed.payment.razorpayOrderId).toBe(rzp); // reopen Razorpay with the same order

    await c.post(`/dev/payments/${rzp}/capture`, { method: "card" }).expect(200);
    await waitFor(async () => PAID.includes((await status(c, res.body.orderId)).status));
    expect((await order(res.body.orderId))!.payment.display).toBe("Visa •••• 4821");
  });

  it("expires unpaid orders and returns the stock; a late payment still goes through if stock remains", async () => {
    const c = await shopper();
    const sku = briefSku(7, "navy", "XL");
    await setStock(t.moduleRef, sku, 5);
    await fill(c, [sku]);
    const res = await placeOrder(c).expect(201);
    await model(t.moduleRef, StockReservation.name).updateOne(
      { orderId: res.body.orderId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    await t.moduleRef.get(InventoryService).releaseExpired();
    await waitFor(async () => (await order(res.body.orderId))!.status === "expired");
    expect(await stock(sku)).toMatchObject({ available: 5, reserved: 0 });

    await razorpayWebhook(
      t,
      "payment.captured",
      captured(res.body.payment.razorpayOrderId, res.body.total),
    ).expect(200);
    await waitFor(async () => PAID.includes((await order(res.body.orderId))!.status));
    expect(await stock(sku)).toMatchObject({ onHand: 4, available: 4, reserved: 0 });
  });

  it("a late payment for stock that's gone cancels the order and refunds it", async () => {
    const c = await shopper();
    const sku = briefSku(7, "graphite", "XL");
    await setStock(t.moduleRef, sku, 1);
    await fill(c, [sku]);
    const res = await placeOrder(c).expect(201);
    await model(t.moduleRef, StockReservation.name).updateOne(
      { orderId: res.body.orderId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    await t.moduleRef.get(InventoryService).releaseExpired();
    await waitFor(async () => (await order(res.body.orderId))!.status === "expired");
    await setStock(t.moduleRef, sku, 0); // someone else bought it

    const entity = captured(res.body.payment.razorpayOrderId, res.body.total);
    await razorpayWebhook(t, "payment.captured", entity).expect(200);
    await waitFor(async () => (await order(res.body.orderId))!.payment.status === "refunded");
    expect(await order(res.body.orderId)).toMatchObject({
      status: "cancelled",
      totals: { refunded: res.body.total },
    });
    expect(MockPaymentProvider.refunds.at(-1)).toMatchObject({
      paymentId: entity.id,
      amountPaise: res.body.total,
    });
  });

  it("only one of two shoppers gets the last unit", async () => {
    const sku = briefSku(3, "sand", "M");
    await setStock(t.moduleRef, sku, 1);
    const [a, b] = [await shopper(), await shopper()];
    await fill(a, [sku]);
    await fill(b, [sku]);
    const results = await Promise.all([placeOrder(a), placeOrder(b)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.code).toBe("OUT_OF_STOCK");
    expect(await stock(sku)).toMatchObject({ available: 0, reserved: 1 });
  });

  it("COD is confirmed straight away with the ₹49 fee; the coupon is redeemed", async () => {
    const c = await shopper();
    await fill(c, [BLK, GRA, NVY], "pack3");
    await c.post("/cart/coupon", { code: "SHIELD10" }).expect(200);
    const res = await placeOrder(c, checkoutBody({ paymentMethod: "cod", delivery: "express" })).expect(201);
    // 2,427 − 10% (243) = 2,184 + Express 99 + COD 49
    expect(res.body).toMatchObject({ status: "paid", payment: null }); // COD: confirmed in the checkout response
    expect(rupees(res.body.total)).toBe(2332);
    const o = await order(res.body.orderId);
    expect(o).toMatchObject({
      payment: { method: "cod", display: "Cash on delivery" },
      totals: { codFee: 4_900, delivery: 9_900, couponOff: 24_300 },
      coupon: { code: "SHIELD10" },
    });
    expect(
      await model(t.moduleRef, CouponRedemption.name).countDocuments({ orderId: res.body.orderId }),
    ).toBe(1);
    expect((await c.get("/cart/count")).body.count).toBe(0);
  });

  it("paying fully with store credit confirms without Razorpay", async () => {
    const c = await shopper();
    const tx = t.moduleRef.get(MongoTx);
    await tx.run((s) => t.moduleRef.get(StoreCreditService).credit(s, c.userId, 200_000, "goodwill"));
    await fill(c);
    const res = await placeOrder(c, checkoutBody({ useStoreCredit: true })).expect(201);
    expect(res.body).toMatchObject({ status: "paid", total: 0, payment: null });
    expect((await c.get("/me/store-credit")).body.balance).toBe(200_000 - 97_800);
  });

  it("refuses Refill on COD, unserviceable PINs, COD where unavailable and empty carts", async () => {
    const c = await shopper();
    await placeOrder(c)
      .expect(400)
      .then((r) => expect(r.body.code).toBe("CART_EMPTY"));
    await fill(c, [BLK], "refill");
    // Refill renews by mandate (T15): card or UPI only.
    const refill = await placeOrder(c, checkoutBody({ paymentMethod: "cod" })).expect(400);
    expect(refill.body.code).toBe("REFILL_PAYMENT_METHOD");

    const d = await shopper();
    await fill(d);
    // A PIN with no listed courier still ships (fallback estimate), but prepaid only.
    const far = await placeOrder(
      d,
      checkoutBody({ paymentMethod: "cod", address: { ...checkoutBody().address!, pin: "799001" } }),
    ).expect(400);
    expect(far.body.code).toBe("COD_NOT_ALLOWED");
    const noCod = await placeOrder(
      d,
      checkoutBody({ paymentMethod: "cod", address: { ...checkoutBody().address!, pin: "180001" } }),
    ).expect(400);
    expect(noCod.body.code).toBe("COD_NOT_ALLOWED");
    const express = await placeOrder(
      d,
      checkoutBody({ delivery: "express", address: { ...checkoutBody().address!, pin: "302001" } }),
    ).expect(400);
    expect(express.body.code).toBe("PIN_NOT_SERVICEABLE");
    await d.post("/checkout", checkoutBody()).expect(400); // no Idempotency-Key
    await placeOrder(d, { ...checkoutBody(), addressId: "abc" }).expect(400); // both an address and an id
  });

  it("if Razorpay can't create the order, the stock goes back and the order is cancelled", async () => {
    const c = await shopper();
    const sku = briefSku(3, "graphite", "L");
    await setStock(t.moduleRef, sku, 3);
    await fill(c, [sku]);
    MockPaymentProvider.failNext.createOrder = true;
    const res = await placeOrder(c).expect(502);
    expect(res.body.code).toBe("PAYMENT_FAILED");
    expect(await stock(sku)).toMatchObject({ available: 3, reserved: 0 });
    expect((await c.get("/cart/count")).body.count).toBe(1); // cart kept for another try
  });

  it("uses a saved address, and WELCOME10 stops working after the first order", async () => {
    const c = await shopper();
    await waitFor(
      async () =>
        (
          await c.post("/pricing/quote", {
            lines: [{ purchaseType: "single", picks: [BLK], qty: 1 }],
            couponCode: "WELCOME10",
          })
        ).body.coupon !== null,
    );
    const addr = await c.post("/me/addresses", checkoutBody().address).expect(201);
    await fill(c);
    await c.post("/cart/coupon", { code: "WELCOME10" }).expect(200);
    const res = await placeOrder(
      c,
      checkoutBody({ address: undefined, addressId: addr.body.id, paymentMethod: "cod" }),
    ).expect(201);
    expect(res.body.status).toBe("paid");
    const later = await c
      .post("/pricing/quote", {
        lines: [{ purchaseType: "single", picks: [BLK], qty: 1 }],
        couponCode: "WELCOME10",
      })
      .expect(200);
    expect(later.body.couponError.message).toMatch(/already used|first order/);
  });

  it("lists and removes saved payment methods (tokens live at Razorpay)", async () => {
    const c = await shopper();
    await fill(c);
    await placeOrder(c).expect(201); // creates the Razorpay customer
    const customerId = "cust_mock9876543210";
    MockPaymentProvider.tokens.set(customerId, [
      { id: "token_1", method: "card", brand: "Visa", last4: "4821", expMonth: 8, expYear: 2028, vpa: null },
    ]);
    const { body } = await c.get("/me/payment-methods").expect(200);
    expect(body.items).toEqual([
      {
        id: "token_1",
        method: "card",
        brand: "Visa",
        last4: "4821",
        expiry: "08/28",
        display: "Visa •••• 4821",
      },
    ]);
    const other = await shopper();
    await other.delete("/me/payment-methods/token_1").expect(404);
    await c.delete("/me/payment-methods/token_1").expect(204);
    expect((await c.get("/me/payment-methods")).body.items).toEqual([]);
  });
});
