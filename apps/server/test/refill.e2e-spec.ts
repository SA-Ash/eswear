import type { TestingModule } from "@nestjs/testing";
import { Types } from "mongoose";
import { briefSku } from "@eswear/shared";
import { CLOCK, FakeClock } from "../src/infra/clock/clock";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { MockPaymentProvider } from "../src/modules/payments/mock.provider";
import { MandateDoc } from "../src/modules/refill/refill.schema";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { model, seed } from "./support/catalog";
import { checkoutBody, HOME, placeOrder } from "./support/checkout";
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
const DAY = 24 * 3600 * 1000;
const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b).getTime() - new Date(a).getTime()) / DAY);

describe("T15 Refill plan management", () => {
  let t: TestApp;
  let worker: TestingModule;
  const clock = new FakeClock(new Date());
  let n = 0;
  const shopper = () => signedInClient(t, `refill${++n}@example.com`);
  const plan = (c: Client) =>
    c
      .get("/me/refill")
      .expect(200)
      .then((r) => r.body);

  /** Buys a Refill 3-pack box (Black, Graphite, Navy · M) paid by card, and waits for the plan. */
  async function subscribe(c: Client, picks = [BLK, GRA, NVY], frequency?: number) {
    await c
      .post("/cart/items", {
        purchaseType: "refill",
        picks,
        ...(frequency ? { refillFrequencyMonths: frequency } : {}),
      })
      .expect(201);
    const res = await placeOrder(c, checkoutBody({ paymentMethod: "card" })).expect(201);
    expect(res.body.payment).toMatchObject({ recurring: true, method: "card" });
    await c.post(`/dev/payments/${res.body.payment.razorpayOrderId}/capture`, { method: "card" }).expect(200);
    await waitFor(async () => (await c.get("/me/refill")).body.status === "active", 15_000);
    return res.body as { orderId: string; number: string; total: number };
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
    clock.set(new Date());
  });

  it("buying a Refill 3-pack starts a plan with 3 upcoming boxes", async () => {
    const c = await shopper();
    await c.get("/me/refill").expect(404);
    const order = await subscribe(c);
    expect((await model<OrderDoc>(t.moduleRef, OrderDoc.name).findById(order.orderId).lean())!.type).toBe(
      "refill",
    );
    const p = await plan(c);
    expect(p).toMatchObject({
      status: "active",
      frequencyMonths: 4,
      payment: { display: "Visa •••• 4821", status: "active" },
      stats: { boxesDelivered: 0, savedPaise: 0 },
      shippingAddress: { name: HOME.name, pin: HOME.pin },
      boxQuote: { totals: { total: 229_200 } },
    });
    expect(p.items.map((i: { sku: string }) => i.sku)).toEqual([BLK, GRA, NVY]);
    expect(p.items[0]).toMatchObject({ colorName: "Black", size: "M", inseam: 5 });
    expect(p.upcoming).toHaveLength(3);
    expect(p.nextBox).toMatchObject({ status: "scheduled", editable: true, total: 229_200 });
    const first = p.past[0];
    expect(first).toMatchObject({ status: "charged", orderNumber: order.number });
    // 4, 8 and 12 months after the first box; each locks 3 days before.
    const months = p.upcoming.map((b: { scheduledFor: string }) =>
      daysBetween(first.scheduledFor, b.scheduledFor),
    );
    expect(months.map((d: number) => Math.round(d / 30.4))).toEqual([4, 8, 12]);
    expect(daysBetween(p.nextBox.locksAt, p.nextBox.scheduledFor)).toBe(3);
  });

  it("Refill needs a card or UPI", async () => {
    const c = await shopper();
    await c.post("/cart/items", { purchaseType: "refill", picks: [BLK] }).expect(201);
    const nb = await placeOrder(c, checkoutBody({ paymentMethod: "netbanking" })).expect(400);
    expect(nb.body.code).toBe("REFILL_PAYMENT_METHOD");
    await placeOrder(c, checkoutBody({ paymentMethod: "cod" })).expect(400);
  });

  it("edits the next box until it locks", async () => {
    const c = await shopper();
    await subscribe(c);
    const edited = await c.put("/me/refill/next-box", { pairs: [NVY, NVY] }).expect(200);
    expect(edited.body.items.map((i: { sku: string }) => i.sku)).toEqual([NVY, NVY]);
    expect(edited.body.boxQuote.totals.total).toBe(152_800); // 2 × 764
    await c.put("/me/refill/next-box", { pairs: [] }).expect(400);
    await c.put("/me/refill/next-box", { pairs: Array(7).fill(BLK) }).expect(400);
    await c.put("/me/refill/next-box", { pairs: ["ACC-0-WASHBAG-OS"] }).expect(400);

    clock.set(new Date(new Date(edited.body.nextBox.locksAt).getTime() + DAY));
    const locked = await c.put("/me/refill/next-box", { pairs: [BLK] }).expect(409);
    expect(locked.body.code).toBe("REFILL_BOX_LOCKED");
    const p = await plan(c);
    expect(p.nextBox.editable).toBe(false);
    await c.post(`/me/refill/boxes/${p.nextBox.id}/skip`, { reason: "travelling" }).expect(409);
  });

  it("changing the frequency re-dates every future box", async () => {
    const c = await shopper();
    await subscribe(c);
    const p = await c.patch("/me/refill/frequency", { frequencyMonths: 2 }).expect(200);
    const first = p.body.past[0].scheduledFor;
    expect(p.body.frequencyMonths).toBe(2);
    expect(
      p.body.upcoming.map((b: { scheduledFor: string }) =>
        Math.round(daysBetween(first, b.scheduledFor) / 30.4),
      ),
    ).toEqual([2, 4, 6]);
    await c.patch("/me/refill/frequency", { frequencyMonths: 5 }).expect(400);
  });

  it("skip, undo, and delay up to 8 weeks", async () => {
    const c = await shopper();
    await subscribe(c);
    let p = await plan(c);
    const next = p.nextBox;
    p = (await c.post(`/me/refill/boxes/${next.id}/skip`, { reason: "enough_pairs" }).expect(200)).body;
    expect(p.upcoming.find((b: { id: string }) => b.id === next.id)).toMatchObject({
      status: "skipped",
      skipReason: "enough_pairs",
    });
    expect(p.upcoming.filter((b: { status: string }) => b.status === "scheduled")).toHaveLength(3);
    expect(p.nextBox.id).not.toBe(next.id);

    p = (await c.post(`/me/refill/boxes/${next.id}/undo`).expect(200)).body;
    expect(p.nextBox.id).toBe(next.id);
    expect(p.upcoming.filter((b: { status: string }) => b.status === "scheduled")).toHaveLength(3);

    const second = p.upcoming[1];
    p = (await c.post(`/me/refill/boxes/${next.id}/delay`, { weeks: 3 }).expect(200)).body;
    expect(daysBetween(next.scheduledFor, p.nextBox.scheduledFor)).toBe(21);
    expect(p.nextBox.delayedFrom).toBe(next.scheduledFor);
    expect(daysBetween(second.scheduledFor, p.upcoming[1].scheduledFor)).toBe(21); // later boxes move too
    const tooFar = await c.post(`/me/refill/boxes/${next.id}/delay`, { weeks: 6 }).expect(400);
    expect(tooFar.body.fields).toHaveProperty("weeks");
    await c.post(`/me/refill/boxes/${next.id}/delay`, { weeks: 5 }).expect(200); // 8 weeks in total is fine
  });

  it("pause, resume, change address", async () => {
    const c = await shopper();
    await subscribe(c);
    const before = await plan(c);
    const paused = (await c.post("/me/refill/pause", { months: 2 }).expect(200)).body;
    expect(paused).toMatchObject({ status: "paused", pausedUntil: expect.any(String) });
    expect(Math.round(daysBetween(before.nextBox.scheduledFor, paused.nextBox.scheduledFor) / 30.4)).toBe(2);
    await c.post("/me/refill/pause", { months: 1 }).expect(409);
    await c.post("/me/refill/pause", { months: 4 }).expect(400);
    expect((await c.post("/me/refill/resume").expect(200)).body).toMatchObject({
      status: "active",
      pausedUntil: null,
    });

    const office = await c
      .post("/me/addresses", { ...HOME, label: "work", line1: "Floor 6, Cyber Towers", pin: "500081" })
      .expect(201);
    const moved = (await c.patch("/me/refill/address", { addressId: office.body.id }).expect(200)).body;
    expect(moved.shippingAddress).toMatchObject({
      addressId: office.body.id,
      line1: "Floor 6, Cyber Towers",
      pin: "500081",
    });
  });

  it("updates the payment method with a refunded ₹1 registration", async () => {
    const c = await shopper();
    await subscribe(c);
    const session = (await c.patch("/me/refill/payment").expect(200)).body;
    expect(session).toMatchObject({ amount: 100, recurring: true });
    await c.post(`/dev/payments/${session.razorpayOrderId}/capture`, { method: "upi" }).expect(200);
    await waitFor(async () => (await plan(c)).payment.display === "UPI · test@okhdfc");
    expect(MockPaymentProvider.refunds.at(-1)).toMatchObject({ amountPaise: 100 });
    const planId = new Types.ObjectId((await plan(c)).id as string);
    expect(
      await model(t.moduleRef, MandateDoc.name).countDocuments({
        planId,
        status: "active",
        display: "Visa •••• 4821",
      }),
    ).toBe(0);
    expect(await model(t.moduleRef, MandateDoc.name).countDocuments({ planId, status: "cancelled" })).toBe(1);
  });

  it("cancel ends the plan, its boxes and the mandate", async () => {
    const c = await shopper();
    await subscribe(c);
    await c.post("/me/refill/cancel", { reason: "too_expensive", comment: "Budget" }).expect(200);
    const p = await plan(c);
    expect(p).toMatchObject({
      status: "cancelled",
      upcoming: [],
      nextBox: null,
      payment: { status: "cancelled" },
    });
    await c.post("/me/refill/pause", { months: 1 }).expect(404);
    // A new subscription starts a fresh plan.
    await subscribe(c, [BLK]);
    expect((await plan(c)).status).toBe("active");
  });
});
