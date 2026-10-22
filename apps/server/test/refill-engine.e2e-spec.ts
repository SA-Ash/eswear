import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { CLOCK, FakeClock } from "../src/infra/clock/clock";
import { InventoryItem } from "../src/modules/catalog/inventory.schema";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { MockPaymentProvider } from "../src/modules/payments/mock.provider";
import { RefillEngine } from "../src/modules/refill/refill.engine";
import { RefillBoxDoc } from "../src/modules/refill/refill.schema";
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

const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;

describe("T16 Refill engine", () => {
  let t: TestApp;
  let worker: TestingModule;
  const clock = new FakeClock(new Date());
  let n = 0;
  const engine = () => t.moduleRef.get(RefillEngine);
  const plan = (c: Client) =>
    c
      .get("/me/refill")
      .expect(200)
      .then((r) => r.body);
  const box = (id: string) => model<RefillBoxDoc>(t.moduleRef, RefillBoxDoc.name).findById(id).lean();
  const order = (id: string) => model<OrderDoc>(t.moduleRef, OrderDoc.name).findById(id).lean();
  const stock = (sku: string) =>
    model<InventoryItem>(t.moduleRef, InventoryItem.name).findOne({ sku }).lean();
  const mails = (to: string, subject: RegExp) =>
    MemoryInbox.sent.filter(
      (s) =>
        s.channel === "email" &&
        s.message.to === to &&
        subject.test((s.message as { subject?: string }).subject ?? ""),
    );

  /** A shopper on a 1-pair Refill plan for `sku` (paid by card), with a distinct SKU per test. */
  async function subscriber(sku: string) {
    const email = `engine${++n}@example.com`;
    const c = await signedInClient(t, email, { firstName: "Ravi" });
    await c.post("/cart/items", { purchaseType: "refill", picks: [sku] }).expect(201);
    const res = await placeOrder(
      c,
      checkoutBody({ paymentMethod: "card", contact: { email, phone: "9876543210" } }),
    ).expect(201);
    await c.post(`/dev/payments/${res.body.payment.razorpayOrderId}/capture`, { method: "card" }).expect(200);
    await waitFor(async () => (await c.get("/me/refill")).body.status === "active", 15_000);
    return { c, email, firstOrderId: res.body.orderId as string };
  }

  /** Delivers an order through the courier simulator. */
  async function deliver(c: Client, orderId: string) {
    await waitFor(async () => !!(await order(orderId))?.shipment?.awb, 15_000);
    await c.post(`/dev/shipments/${(await order(orderId))!.shipment!.awb}/delivered`, {}).expect(200);
    await waitFor(async () => (await order(orderId))!.status === "delivered");
  }

  beforeAll(async () => {
    await useTestEnv({ EMAIL_PROVIDER: "memory", SMS_PROVIDER: "memory", WHATSAPP_PROVIDER: "memory" });
    t = await createTestApp({ overrides: [{ provide: CLOCK, useValue: clock }] });
    worker = await createTestWorker();
    await seed(t.moduleRef);
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });
  beforeEach(() => {
    MemoryInbox.reset();
    MockPaymentProvider.recurringOutcome = "captured";
    clock.set(new Date());
  });

  it("full cycle: scheduled → locked (stock set aside) → charged → order → delivered, with plan stats", async () => {
    const sku = briefSku(3, "black", "M");
    const { c } = await subscriber(sku);
    const p = await plan(c);
    const next = p.nextBox;

    clock.set(new Date(new Date(next.locksAt).getTime() + HOUR));
    expect(await engine().lock()).toBeGreaterThanOrEqual(1);
    const locked = await box(next.id);
    expect(locked).toMatchObject({ status: "locked", items: [{ sku }] });
    expect((await stock(sku))!.committedRefill).toBe(1);
    await c.put("/me/refill/next-box", { pairs: [sku, sku] }).expect(409);

    const before = await stock(sku);
    clock.set(new Date(new Date(`${next.scheduledFor}T06:00:00+05:30`).getTime() + HOUR));
    expect(await engine().charge()).toBeGreaterThanOrEqual(1);
    await waitFor(async () => (await box(next.id))!.status === "charged");
    const charged = (await box(next.id))!;
    const renewal = (await order(charged.orderId!.toString()))!;
    expect(renewal).toMatchObject({
      type: "refill",
      refillBoxId: charged._id,
      totals: { total: 76_400 + 7_900 },
      payment: { display: "Visa •••• 4821" },
    });
    expect(MockPaymentProvider.charges.at(-1)).toMatchObject({ amountPaise: 84_300 });
    const after = await stock(sku);
    expect(after).toMatchObject({
      committedRefill: 0,
      onHand: before!.onHand - 1,
      available: before!.available + 1 - 1 + 0,
    });

    await deliver(c, renewal._id.toString());
    await waitFor(async () => (await box(next.id))!.status === "delivered");
    const done = await plan(c);
    expect(done.stats.boxesDelivered).toBe(1);
    expect(done.stats.savedPaise).toBe(149_900 - 76_400);
    expect(done.upcoming.filter((b: { status: string }) => b.status === "scheduled")).toHaveLength(3);
    expect(done.past.find((b: { id: string }) => b.id === next.id)).toMatchObject({
      status: "delivered",
      orderNumber: renewal.number,
    });
  });

  it("a declined charge retries daily, then pauses the plan for payment; a new card restarts it", async () => {
    const sku = briefSku(3, "graphite", "M");
    const { c, email } = await subscriber(sku);
    const next = (await plan(c)).nextBox;
    MockPaymentProvider.recurringOutcome = "failed";
    clock.set(new Date(new Date(`${next.scheduledFor}T06:00:00+05:30`).getTime() + HOUR));
    await engine().lock();
    for (let attempt = 1; attempt <= 4; attempt++) {
      await engine().charge();
      expect((await box(next.id))!.chargeAttempts).toBe(attempt);
      if (attempt < 4) {
        expect(await box(next.id)).toMatchObject({
          status: "locked",
          lastChargeError: "Mandate charge declined (simulated)",
        });
        expect(await engine().charge()).toBe(0); // not due again until tomorrow
        clock.advanceDays(1);
      }
    }
    expect((await box(next.id))!.status).toBe("failed");
    expect((await plan(c)).status).toBe("payment_failed");
    await waitFor(() => mails(email, /couldn't charge/).length === 1);
    expect(
      await model(t.moduleRef, OrderDoc.name).countDocuments({
        refillBoxId: (await box(next.id))!._id,
        status: "cancelled",
      }),
    ).toBe(4);

    const session = (await c.patch("/me/refill/payment").expect(200)).body;
    await c.post(`/dev/payments/${session.razorpayOrderId}/capture`, { method: "upi" }).expect(200);
    await waitFor(async () => (await plan(c)).status === "active");
  });

  it("ship now: refused while a box is on its way, then charges today and restarts the cycle", async () => {
    const sku = briefSku(3, "navy", "M");
    const { c, firstOrderId } = await subscriber(sku);
    const blocked = await c.post("/me/refill/ship-now").set("Idempotency-Key", "ship-now-1").expect(409);
    expect(blocked.body.code).toBe("REFILL_SHIPMENT_IN_PROGRESS");

    await deliver(c, firstOrderId);
    await waitFor(async () => (await plan(c)).past.some((b: { status: string }) => b.status === "delivered"));
    const res = await c.post("/me/refill/ship-now").set("Idempotency-Key", "ship-now-2").expect(200);
    const today = new Date(clock.now().getTime() + 5.5 * HOUR).toISOString().slice(0, 10);
    const shipped =
      res.body.upcoming.find((b: { status: string }) => b.status === "charging") ??
      res.body.past.find((b: { scheduledFor: string; status: string }) => b.scheduledFor === today);
    expect(shipped).toBeTruthy();
    await waitFor(async () =>
      (await plan(c)).past.some(
        (b: { scheduledFor: string; status: string }) => b.scheduledFor === today && b.status === "charged",
      ),
    );
    const p = await plan(c);
    // Next box 4 months from today.
    expect(
      Math.round((new Date(p.nextBox.scheduledFor).getTime() - new Date(today).getTime()) / DAY / 30.4),
    ).toBe(4);
  });

  it("reminds once, 5 days before, unless reminders are off", async () => {
    const sku = briefSku(7, "black", "M");
    const { c, email } = await subscriber(sku);
    const next = (await plan(c)).nextBox;
    clock.set(new Date(new Date(`${next.scheduledFor}T06:00:00+05:30`).getTime() - 4 * DAY));
    expect(await engine().remind()).toBeGreaterThanOrEqual(1);
    await waitFor(() => mails(email, /Refill box ships/).length === 1);
    expect(await engine().remind()).toBe(0);
    expect(mails(email, /Refill box ships/)).toHaveLength(1);

    const quiet = await subscriber(briefSku(7, "graphite", "M"));
    await quiet.c.patch("/me/notification-prefs", { refillReminders: false }).expect(200);
    const qNext = (await plan(quiet.c)).nextBox;
    clock.set(new Date(new Date(`${qNext.scheduledFor}T06:00:00+05:30`).getTime() - 4 * DAY));
    await engine().remind();
    await new Promise((r) => setTimeout(r, 500));
    expect(mails(quiet.email, /Refill box ships/)).toHaveLength(0);
  });

  it("a pending charge completes on the webhook, and renewals don't touch the cart", async () => {
    const sku = briefSku(7, "navy", "M");
    const { c } = await subscriber(sku);
    await c.post("/cart/items", { purchaseType: "single", picks: [briefSku(5, "black", "L")] }).expect(201);
    const next = (await plan(c)).nextBox;
    MockPaymentProvider.recurringOutcome = "pending";
    clock.set(new Date(new Date(`${next.scheduledFor}T06:00:00+05:30`).getTime() + HOUR));
    await engine().lock();
    await engine().charge();
    const charging = (await box(next.id))!;
    expect(charging.status).toBe("charging");
    const pending = (await order(charging.orderId!.toString()))!;
    await razorpayWebhook(
      t,
      "payment.captured",
      captured(pending.payment.razorpayOrderId!, pending.totals.total, {
        method: "card",
        vpa: null,
        card: { last4: "4821", network: "Visa" },
      }),
    ).expect(200);
    await waitFor(async () => (await box(next.id))!.status === "charged");
    expect((await c.get("/cart/count")).body.count).toBe(1);
  });
});
