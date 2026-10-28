import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { MongoTx } from "../src/infra/mongo/mongo-tx.service";
import { InventoryService } from "../src/modules/catalog/inventory.service";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { ContentService } from "../src/modules/content/content.service";
import { model, seed, setStock } from "./support/catalog";
import { checkoutBody, placeOrder } from "./support/checkout";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { type Client, client, signedInClient } from "./support/users";

const BLK = briefSku(5, "black", "M");
const GRA = briefSku(5, "graphite", "M");
const NVY = briefSku(5, "navy", "M");
const SAND_L = briefSku(5, "sand", "L");

describe("T19 overview & back-in-stock", () => {
  let t: TestApp;
  let worker: TestingModule;
  let n = 0;
  const shopper = () => signedInClient(t, `ov${++n}@example.com`, { firstName: "Ravi", lastName: "Menon" });
  const orders = () => model<OrderDoc>(t.moduleRef, OrderDoc.name);
  const emailsTo = (to: string) =>
    MemoryInbox.sent
      .filter((s) => s.channel === "email" && s.message.to === to)
      .map((s) => s.message as unknown as { subject: string; text: string });
  const restock = (sku: string, qty: number) =>
    t.moduleRef
      .get(MongoTx)
      .run((s) => t.moduleRef.get(InventoryService).restock(s, sku, qty, "restock", "test"));

  /** COD order → courier simulator → delivered. */
  async function buyAndDeliver(c: Client, picks: string[], purchaseType: "single" | "pack3" = "single") {
    await c.post("/cart/items", { purchaseType, picks }).expect(201);
    const o = await placeOrder(c, checkoutBody({ paymentMethod: "cod" })).expect(201);
    await waitFor(async () => !!(await orders().findById(o.body.orderId).lean())?.shipment?.awb, 15_000);
    const awb = (await orders().findById(o.body.orderId).lean())!.shipment!.awb;
    await c.post(`/dev/shipments/${awb}/delivered`, {}).expect(200);
    await waitFor(async () => (await orders().findById(o.body.orderId).lean())!.status === "delivered");
    return o.body.orderId as string;
  }

  beforeAll(async () => {
    await useTestEnv({ EMAIL_PROVIDER: "memory", SMS_PROVIDER: "memory", WHATSAPP_PROVIDER: "memory" });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
    await t.moduleRef.get(ContentService).seed();
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });
  beforeEach(() => MemoryInbox.reset());

  it("new customer: empty drawer, no Refill card, 3 tips", async () => {
    const c = await shopper();
    const res = await c.get("/me/overview").expect(200);
    expect(res.body).toMatchObject({
      firstName: "Ravi",
      refill: null,
      drawer: { pairsOwned: 0, savedOnPlan: 0, pairsOverAYear: 0, lastDeliveredAt: null },
      recentOrders: [],
    });
    expect(res.body.tips).toHaveLength(3);
    expect(res.body.tips[0].featured).toBe(true);
  });

  it("drawer counts delivered pairs, old pairs, and shows the Refill card with allowed actions", async () => {
    const c = await shopper();
    const old = await buyAndDeliver(c, [BLK, GRA, NVY], "pack3");
    await buyAndDeliver(c, [BLK]);
    // The 3-pack arrived 13 months ago.
    await orders().updateOne(
      { _id: old },
      { $set: { deliveredAt: new Date(Date.now() - 395 * 24 * 3600 * 1000) } },
    );

    await c.post("/cart/items", { purchaseType: "refill", picks: [BLK, GRA, NVY] }).expect(201);
    const r = await placeOrder(c, checkoutBody({ paymentMethod: "card" })).expect(201);
    await c.post(`/dev/payments/${r.body.payment.razorpayOrderId}/capture`, { method: "card" }).expect(200);
    await waitFor(async () => (await c.get("/me/refill")).body.status === "active", 15_000);

    const ov = (await c.get("/me/overview").expect(200)).body;
    expect(ov.drawer).toMatchObject({ pairsOwned: 4, pairsOverAYear: 3 });
    expect(ov.drawer.lastDeliveredAt).toBeTruthy();
    expect(ov.recentOrders).toHaveLength(3);
    expect(ov.recentOrders[0].id).toBe(r.body.orderId);
    expect(ov.refill).toMatchObject({
      status: "active",
      frequencyMonths: 4,
      nextBox: { pairs: 3 },
      payment: { status: "active" },
      actions: { editBox: true, skip: true, delay: true, pause: true, resume: false, updatePayment: true },
    });
    expect(ov.refill.daysToGo).toBeGreaterThan(100);
    expect(ov.refill.nextShipDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    await c.post("/me/refill/pause", { months: 1 }).expect(200);
    const paused = (await c.get("/me/overview").expect(200)).body.refill;
    expect(paused).toMatchObject({
      status: "paused",
      actions: { pause: false, resume: true, skip: false, shipNow: false },
    });
  });

  it("restocking a sold-out SKU emails each watcher exactly once, then clears Notify me", async () => {
    await setStock(t.moduleRef, SAND_L, 0);
    const a = await shopper();
    const b = await shopper();
    const silent = await shopper();
    const emails = [`ov${n - 2}@example.com`, `ov${n - 1}@example.com`, `ov${n}@example.com`];
    const watch = async (c: Client) => {
      const w = await c.post("/me/wishlist", { sku: SAND_L }).expect(201);
      await c.post(`/me/wishlist/${w.body.id}/notify`, {}).expect(200);
      return w.body.id as string;
    };
    const aItem = await watch(a);
    await watch(b);
    await watch(silent);
    await silent.patch("/me/notification-prefs", { backInStock: false }).expect(200);

    // ETA while sold out: "Out of stock · back Nov 6".
    await t.moduleRef.get(InventoryService).setRestockEta(SAND_L, new Date("2026-11-06T12:00:00+05:30"));
    const item = (await a.get("/me/wishlist")).body.items.find((i: { sku: string }) => i.sku === SAND_L);
    expect(item).toMatchObject({ stock: "out_of_stock", left: null, restockEta: "2026-11-06" });

    await restock(SAND_L, 4);
    await waitFor(() => emailsTo(emails[0]!).length > 0 && emailsTo(emails[1]!).length > 0);
    expect(emailsTo(emails[0]!)[0]!.subject).toBe("Back in stock: Shielded Boxer Brief · Sand · L");
    expect(emailsTo(emails[0]!)[0]!.text).toContain("/products/shield-boxer-brief?color=sand&size=L");

    const after = (await a.get("/me/wishlist")).body.items.find((i: { sku: string }) => i.sku === SAND_L);
    expect(after).toMatchObject({ notifyOnRestock: false, stock: "low", left: 4, restockEta: null });
    // Turned off: no email, and Notify me stays on for next time.
    const quiet = (await silent.get("/me/wishlist")).body.items.find(
      (i: { sku: string }) => i.sku === SAND_L,
    );
    expect(quiet.notifyOnRestock).toBe(true);
    expect(emailsTo(emails[2]!)).toEqual([]);

    // Sells out and comes back the same day: no second email within 24 h.
    await a.post(`/me/wishlist/${aItem}/notify`, {}).expect(200);
    await setStock(t.moduleRef, SAND_L, 0);
    await restock(SAND_L, 2);
    await new Promise((r) => setTimeout(r, 1500));
    expect(emailsTo(emails[0]!)).toHaveLength(1);
  });

  it("product variants carry the restock date while sold out", async () => {
    await setStock(t.moduleRef, GRA, 0);
    await t.moduleRef.get(InventoryService).setRestockEta(GRA, new Date("2026-11-06T12:00:00+05:30"));
    const p = await client(t).get("/products/shield-boxer-brief").expect(200);
    const v = p.body.variants.find((x: { sku: string }) => x.sku === GRA);
    expect(v).toMatchObject({ stock: "out_of_stock", restockEta: "2026-11-06" });
    await restock(GRA, 50);
    // The worker refreshes the catalog cache on the stock change.
    const variant = async () =>
      (await client(t).get("/products/shield-boxer-brief").expect(200)).body.variants.find(
        (x: { sku: string }) => x.sku === GRA,
      );
    await waitFor(async () => (await variant()).stock === "in_stock");
    expect(await variant()).toMatchObject({ stock: "in_stock", restockEta: null });
  });
});
