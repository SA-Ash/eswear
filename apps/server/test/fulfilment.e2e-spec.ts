import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { OutboxEventDoc } from "../src/infra/outbox/outbox-event.schema";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { model, seed, setStock } from "./support/catalog";
import { checkoutBody, placeOrder } from "./support/checkout";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { client, type Client, signedInClient } from "./support/users";

const TOKEN = "shiprocket-test-token-1234";
const BLK = briefSku(5, "black", "M");

describe("T13 fulfilment & order history", () => {
  let t: TestApp;
  let worker: TestingModule;
  let dir: string;
  let n = 0;
  const shopper = () => signedInClient(t, `ful${++n}@example.com`, { firstName: "Marcus" });
  const order = (id: string) => model<OrderDoc>(t.moduleRef, OrderDoc.name).findById(id).lean();
  const mailTo = (to: string, subject: RegExp) =>
    MemoryInbox.sent.filter(
      (s) =>
        s.channel === "email" &&
        s.message.to === to &&
        subject.test((s.message as { subject?: string }).subject ?? ""),
    );

  /** A COD order (confirmed at once) that has its invoice and shipment. */
  async function paidOrder(c: Client, email: string, picks = [BLK]) {
    await c.post("/cart/items", { purchaseType: picks.length === 3 ? "pack3" : "single", picks }).expect(201);
    const res = await placeOrder(
      c,
      checkoutBody({ paymentMethod: "cod", contact: { email, phone: "9876543210" } }),
    ).expect(201);
    await waitFor(async () => {
      const o = await order(res.body.orderId);
      return !!o?.invoice && !!o?.shipment?.awb;
    }, 15_000);
    return {
      id: res.body.orderId as string,
      number: res.body.number as string,
      awb: (await order(res.body.orderId))!.shipment!.awb!,
    };
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "eswear-invoices-"));
    await useTestEnv({
      EMAIL_PROVIDER: "memory",
      SMS_PROVIDER: "memory",
      WHATSAPP_PROVIDER: "memory",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: dir,
      STORAGE_LOCAL_PUBLIC_BASE: "/v1",
      SHIPROCKET_WEBHOOK_TOKEN: TOKEN,
    });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
    rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(() => MemoryInbox.reset());

  it("after payment: confirmation message, GST invoice, shipment booked", async () => {
    const c = await shopper();
    const o = await paidOrder(c, "confirm@example.com");
    const doc = await order(o.id);
    expect(doc).toMatchObject({
      status: "processing",
      invoice: { number: expect.stringMatching(/^SW\/\d{2}-\d{2}\/\d{5}$/) },
      shipment: { awb: expect.stringMatching(/^MOCKAWB/), courier: "Mock Surface" },
    });
    expect(doc!.timeline.map((e) => e.status)).toEqual(["pending_payment", "paid", "processing"]);
    await waitFor(() => mailTo("confirm@example.com", /confirmed/).length === 1);
    const sms = MemoryInbox.lastTo("+919876543210");
    expect(sms?.channel).toBe("sms");
    // The sales inbox hears about every paid order.
    await waitFor(() => mailTo("sales@eswear.in", new RegExp(`New order ${o.number}`)).length === 1);
    const sales = mailTo("sales@eswear.in", /New order/)[0]!.message as { text: string };
    expect(sales.text).toContain("Shielded Boxer Brief");
    expect(sales.text).toContain("9876543210");

    const inv = await c.get(`/me/orders/${o.id}/invoice`).expect(200);
    expect(inv.body.number).toBe(doc!.invoice!.number);
    const pdf = await c.agent
      .get(inv.body.url)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (d: Buffer) => chunks.push(d));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");
  });

  it("lists and shows orders; other people's are 404", async () => {
    const c = await shopper();
    const o = await paidOrder(c, "list@example.com", [BLK, BLK, BLK]);
    const list = await c.get("/me/orders").expect(200);
    expect(list.body).toMatchObject({ page: 1, total: 1 });
    expect(list.body.items[0]).toMatchObject({
      id: o.id,
      number: o.number,
      type: "one_time",
      status: "processing",
      itemCount: 3,
      summary: 'Shielded Boxer Brief · 3-pack · Black · 5" · M',
    });
    expect((await c.get("/me/orders?type=refill").expect(200)).body.total).toBe(0);

    const { body } = await c.get(`/me/orders/${o.id}`).expect(200);
    expect(body).toMatchObject({
      payment: { method: "cod", display: "Cash on delivery" },
      shippingAddress: { name: "Marcus Kade", pin: "500010" },
      delivery: { method: "standard", etaLabel: expect.stringMatching(/–/) },
      invoice: { number: expect.any(String) },
      returnableUntil: null,
      returnable: [],
    });
    expect(body.items[0]).toMatchObject({ lineId: "L1", purchaseType: "pack3", pairs: 3, qty: 1 });
    const stranger = await shopper();
    await stranger.get(`/me/orders/${o.id}`).expect(404);
    await stranger.get(`/me/orders/${o.id}/invoice`).expect(404);
    await client(t).get("/me/orders").expect(401);
  });

  it("courier updates move the order along with a message per step, and delivery opens the 60-night window", async () => {
    const c = await shopper();
    const o = await paidOrder(c, "track@example.com");
    await c.post(`/dev/shipments/${o.awb}/in_transit`, {}).expect(200);
    await waitFor(async () => (await order(o.id))!.status === "shipped");
    await waitFor(() => mailTo("track@example.com", /has shipped/).length === 1);
    await c.post(`/dev/shipments/${o.awb}/out_for_delivery`, {}).expect(200);
    await waitFor(async () => (await order(o.id))!.status === "out_for_delivery");
    await c.post(`/dev/shipments/${o.awb}/delivered`, {}).expect(200);
    await waitFor(async () => (await order(o.id))!.status === "delivered");
    await waitFor(() => mailTo("track@example.com", /delivered/).length === 1);

    const doc = await order(o.id);
    expect(doc!.timeline.map((e) => e.status)).toEqual([
      "pending_payment",
      "paid",
      "processing",
      "shipped",
      "out_for_delivery",
      "delivered",
    ]);
    const delivered = await model<OutboxEventDoc>(t.moduleRef, OutboxEventDoc.name)
      .find({ type: "OrderDelivered", "payload.orderId": o.id })
      .lean();
    expect(delivered).toHaveLength(1);
    expect(delivered[0]!.payload.productIds).toHaveLength(1);
    const { body } = await c.get(`/me/orders/${o.id}`).expect(200);
    expect(new Date(body.returnableUntil).getTime() - doc!.deliveredAt!.getTime()).toBeGreaterThan(
      59 * 24 * 3600 * 1000,
    );
    expect(body.returnable).toEqual([{ lineId: "L1", sku: BLK, qty: 1 }]);

    // A repeated "delivered" changes nothing.
    await c.post(`/dev/shipments/${o.awb}/delivered`, {}).expect(200);
    await new Promise((r) => setTimeout(r, 500));
    expect((await order(o.id))!.timeline).toHaveLength(6);
  });

  it("goes via shipped when the courier skips straight to delivered (real webhook)", async () => {
    const c = await shopper();
    const o = await paidOrder(c, "skip@example.com");
    const post = (token: string) =>
      t.http().post("/v1/webhooks/courier-updates").set("x-api-key", token).send({
        awb: o.awb,
        current_status: "DELIVERED",
        current_status_id: 7,
        current_timestamp: "23 10 2026 11:00:00",
      });
    await post("wrong-token-wrong-token").expect(401);
    await post(TOKEN).expect(200);
    await waitFor(async () => (await order(o.id))!.status === "delivered");
    expect((await order(o.id))!.timeline.slice(-2).map((e) => e.status)).toEqual(["shipped", "delivered"]);
    await waitFor(() => mailTo("skip@example.com", /delivered/).length === 1);
    expect(mailTo("skip@example.com", /has shipped/)).toHaveLength(0);
  });

  it("reorders at today's prices, skipping what's out of stock", async () => {
    const c = await shopper();
    const sold = briefSku(3, "navy", "XXL");
    await setStock(t.moduleRef, sold, 5);
    await c.post("/cart/items", { purchaseType: "single", picks: [sold] }).expect(201);
    const o = await paidOrder(c, "re@example.com");
    await setStock(t.moduleRef, sold, 0);
    const { body } = await c.post(`/me/orders/${o.id}/reorder`).expect(200);
    expect(body.added).toEqual(["L2"]);
    expect(body.skipped).toEqual([{ lineId: "L1", reason: "Not enough stock for that quantity" }]);
    expect(body.cart.items.map((i: { picks: string[] }) => i.picks[0])).toEqual([BLK]);
  });
});
