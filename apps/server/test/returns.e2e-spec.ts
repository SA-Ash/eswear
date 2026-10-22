import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { OutboxEventDoc } from "../src/infra/outbox/outbox-event.schema";
import { InventoryItem } from "../src/modules/catalog/inventory.schema";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { MockPaymentProvider } from "../src/modules/payments/mock.provider";
import { PaymentDoc } from "../src/modules/payments/payment.schema";
import { ReturnDoc } from "../src/modules/returns/return.schema";
import { ReturnsService } from "../src/modules/returns/returns.service";
import { model, seed } from "./support/catalog";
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

describe("T14 returns & refunds", () => {
  let t: TestApp;
  let worker: TestingModule;
  let n = 0;
  const shopper = () => signedInClient(t, `ret${++n}@example.com`);
  const order = (id: string) => model<OrderDoc>(t.moduleRef, OrderDoc.name).findById(id).lean();
  const ret = (id: string) => model<ReturnDoc>(t.moduleRef, ReturnDoc.name).findById(id).lean();
  const stock = (sku: string) =>
    model<InventoryItem>(t.moduleRef, InventoryItem.name).findOne({ sku }).lean();

  /** Places an order (UPI paid by webhook, or COD), ships and delivers it. */
  async function deliveredOrder(c: Client, opts: { cod?: boolean; deliver?: boolean } = {}) {
    await c.post("/cart/items", { purchaseType: "pack3", picks: [BLK, GRA, NVY] }).expect(201);
    await c.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    const res = await placeOrder(c, checkoutBody({ paymentMethod: opts.cod ? "cod" : "upi" })).expect(201);
    if (!opts.cod)
      await razorpayWebhook(
        t,
        "payment.captured",
        captured(res.body.payment.razorpayOrderId, res.body.total),
      ).expect(200);
    await waitFor(async () => !!(await order(res.body.orderId))?.shipment?.awb, 15_000);
    const awb = (await order(res.body.orderId))!.shipment!.awb!;
    if (opts.deliver !== false) {
      await c.post(`/dev/shipments/${awb}/delivered`, {}).expect(200);
      await waitFor(async () => (await order(res.body.orderId))!.status === "delivered");
    }
    return { id: res.body.orderId as string, total: res.body.total as number };
  }

  const receive = async (c: Client, returnId: string) => {
    await waitFor(async () => !!(await ret(returnId))?.pickup?.awb);
    await c.post(`/dev/shipments/${(await ret(returnId))!.pickup!.awb}/delivered`, {}).expect(200);
  };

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
  beforeEach(() => {
    MemoryInbox.reset();
    MockPaymentProvider.refundStatus = "processed";
  });

  it("only after delivery, and only within 60 nights", async () => {
    const c = await shopper();
    const early = await deliveredOrder(c, { deliver: false });
    const notYet = await c
      .post(`/me/orders/${early.id}/returns`, {
        items: [{ lineId: "L2", sku: BLK, qty: 1 }],
        reason: "too_small",
      })
      .expect(400);
    expect(notYet.body.code).toBe("RETURN_NOT_ALLOWED");

    const late = await deliveredOrder(c);
    await model(t.moduleRef, OrderDoc.name).updateOne(
      { _id: late.id },
      { $set: { deliveredAt: new Date(Date.now() - 61 * 24 * 3600 * 1000) } },
    );
    const closed = await c
      .post(`/me/orders/${late.id}/returns`, {
        items: [{ lineId: "L2", sku: BLK, qty: 1 }],
        reason: "too_small",
      })
      .expect(400);
    expect(closed.body.code).toBe("RETURN_WINDOW_CLOSED");
    expect((await c.get(`/me/orders/${late.id}`)).body.returnable).toEqual([]);
  });

  it("partial return → pickup → received → refunded to the card/UPI; then the rest → returned", async () => {
    const c = await shopper();
    const o = await deliveredOrder(c);
    const detail = (await c.get(`/me/orders/${o.id}`).expect(200)).body;
    expect(detail.returnable).toEqual([
      { lineId: "L1", sku: BLK, qty: 1 },
      { lineId: "L1", sku: GRA, qty: 1 },
      { lineId: "L1", sku: NVY, qty: 1 },
      { lineId: "L2", sku: BLK, qty: 1 },
    ]);
    await c
      .post(`/me/orders/${o.id}/returns`, {
        items: [{ lineId: "L2", sku: BLK, qty: 2 }],
        reason: "too_small",
      })
      .expect(400);
    await c
      .post(`/me/orders/${o.id}/returns`, {
        items: [{ lineId: "L9", sku: BLK, qty: 1 }],
        reason: "too_small",
      })
      .expect(400);

    const first = await c
      .post(`/me/orders/${o.id}/returns`, {
        items: [{ lineId: "L1", sku: GRA, qty: 1 }],
        reason: "too_large",
        comment: "Size down",
      })
      .expect(201);
    // 3-pack 2,427 → 809 per pair
    expect(first.body).toMatchObject({
      number: expect.stringMatching(/^RT-1\d{4}$/),
      status: "requested",
      items: [{ sku: GRA, qty: 1, refundPaise: 80_900 }],
    });
    await waitFor(async () => (await ret(first.body.id))!.status === "pickup_scheduled");
    expect((await ret(first.body.id))!.pickup).toMatchObject({
      awb: expect.stringMatching(/^MOCKRTN/),
      courier: "Mock Reverse",
    });

    const before = await stock(GRA);
    await receive(c, first.body.id);
    await waitFor(async () => (await ret(first.body.id))!.status === "refunded");
    const done = await ret(first.body.id);
    expect(done!.refund).toMatchObject({
      to: "original",
      amount: 80_900,
      status: "processed",
      creditNote: expect.stringMatching(/^CN\/\d{2}-\d{2}\/\d{5}$/),
    });
    expect(await stock(GRA)).toMatchObject({ onHand: before!.onHand, available: before!.available }); // worn: not restocked
    expect(MockPaymentProvider.refunds.at(-1)).toMatchObject({ amountPaise: 80_900 });
    const o1 = await order(o.id);
    expect(o1).toMatchObject({ status: "partially_returned", totals: { refunded: 80_900 } });
    expect(
      (await model<PaymentDoc>(t.moduleRef, PaymentDoc.name).findOne({ orderId: o1!._id }).lean())!.status,
    ).toBe("partially_refunded");
    expect(
      await model(t.moduleRef, OutboxEventDoc.name).countDocuments({
        type: "ReturnRefunded",
        "payload.returnId": first.body.id,
      }),
    ).toBe(1);

    const listed = await c.get("/me/orders?type=returns").expect(200);
    expect(listed.body.items.map((x: { id: string }) => x.id)).toEqual([o.id]);

    const rest = await c
      .post(`/me/orders/${o.id}/returns`, {
        items: [
          { lineId: "L1", sku: BLK, qty: 1 },
          { lineId: "L1", sku: NVY, qty: 1 },
          { lineId: "L2", sku: BLK, qty: 1 },
        ],
        reason: "not_comfortable",
      })
      .expect(201);
    await receive(c, rest.body.id);
    await waitFor(async () => (await order(o.id))!.status === "returned");
    expect((await c.get(`/me/orders/${o.id}`)).body.returnable).toEqual([]);
    expect((await c.get("/me/returns")).body.items).toHaveLength(2);
  });

  it("refunds to store credit on request, and always for COD orders", async () => {
    const c = await shopper();
    const prepaid = await deliveredOrder(c);
    const r = await c
      .post(`/me/orders/${prepaid.id}/returns`, {
        items: [{ lineId: "L2", sku: BLK, qty: 1 }],
        reason: "changed_mind",
        refundTo: "store_credit",
      })
      .expect(201);
    await receive(c, r.body.id);
    await waitFor(async () => (await ret(r.body.id))!.status === "refunded");
    expect((await c.get("/me/store-credit")).body.balance).toBe(89_900);

    const d = await shopper();
    const cod = await deliveredOrder(d, { cod: true });
    const refused = await d
      .post(`/me/orders/${cod.id}/returns`, {
        items: [{ lineId: "L2", sku: BLK, qty: 1 }],
        reason: "quality",
        refundTo: "original",
      })
      .expect(400);
    expect(refused.body.fields).toHaveProperty("refundTo");
    const ok = await d
      .post(`/me/orders/${cod.id}/returns`, {
        items: [{ lineId: "L2", sku: BLK, qty: 1 }],
        reason: "quality",
        refundTo: "store_credit",
      })
      .expect(201);
    await receive(d, ok.body.id);
    await waitFor(async () => (await ret(ok.body.id))!.status === "refunded");
    expect((await d.get("/me/store-credit")).body.balance).toBe(89_900);
  });

  it("restocks resellable returns (received by hand)", async () => {
    const c = await shopper();
    const o = await deliveredOrder(c);
    const r = await c
      .post(`/me/orders/${o.id}/returns`, {
        items: [{ lineId: "L1", sku: NVY, qty: 1 }],
        reason: "changed_mind",
      })
      .expect(201);
    const before = await stock(NVY);
    const view = await t.moduleRef.get(ReturnsService).markReceived(r.body.id, { resellable: true });
    expect(view.status).toBe("refunded");
    expect(await stock(NVY)).toMatchObject({ onHand: before!.onHand + 1, available: before!.available + 1 });
    // Receiving twice changes nothing.
    await t.moduleRef.get(ReturnsService).markReceived(r.body.id, { resellable: true });
    expect((await stock(NVY))!.onHand).toBe(before!.onHand + 1);
  });

  it("a bank refund that's pending completes on Razorpay's refund.processed webhook", async () => {
    MockPaymentProvider.refundStatus = "pending";
    const c = await shopper();
    const o = await deliveredOrder(c);
    const r = await c
      .post(`/me/orders/${o.id}/returns`, {
        items: [{ lineId: "L2", sku: BLK, qty: 1 }],
        reason: "too_small",
      })
      .expect(201);
    await receive(c, r.body.id);
    await waitFor(async () => (await ret(r.body.id))!.refund?.status === "pending");
    expect((await ret(r.body.id))!.status).toBe("received");
    const refundId = (await ret(r.body.id))!.refund!.razorpayRefundId!;
    await razorpayWebhook(t, "refund.processed", {
      id: refundId,
      status: "processed",
      amount: 89_900,
    }).expect(200);
    await waitFor(async () => (await ret(r.body.id))!.status === "refunded");
    const payment = await model<PaymentDoc>(t.moduleRef, PaymentDoc.name)
      .findOne({ "refunds.razorpayRefundId": refundId })
      .lean();
    expect(payment!.refunds.find((x) => x.razorpayRefundId === refundId)!.status).toBe("processed");
  });
});
