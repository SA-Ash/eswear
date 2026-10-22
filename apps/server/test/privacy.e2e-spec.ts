import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestingModule } from "@nestjs/testing";
import { Types } from "mongoose";
import { briefSku } from "@eswear/shared";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { RefillPlanDoc } from "../src/modules/refill/refill.schema";
import { PrivacyService } from "../src/modules/users/privacy.service";
import { User } from "../src/modules/users/user.schema";
import { model, seed } from "./support/catalog";
import { checkoutBody, HOME, placeOrder } from "./support/checkout";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { type Client, client, signedInClient, TEST_PASSWORD } from "./support/users";

const BLK = briefSku(5, "black", "M");
const GRA = briefSku(5, "graphite", "M");
const NVY = briefSku(5, "navy", "M");

describe("T20 privacy: data export and account deletion", () => {
  let t: TestApp;
  let worker: TestingModule;
  let dir: string;
  const orders = () => model<OrderDoc>(t.moduleRef, OrderDoc.name);
  const order = (id: string) => orders().findById(id).lean();

  /** Waits for the courier booking, then delivers it through the simulator. */
  async function deliver(c: Client, orderId: string) {
    await waitFor(
      async () => !!(await order(orderId))?.shipment?.awb && !!(await order(orderId))?.invoice,
      15_000,
    );
    await c.post(`/dev/shipments/${(await order(orderId))!.shipment!.awb}/delivered`, {}).expect(200);
    await waitFor(async () => (await order(orderId))!.status === "delivered");
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "eswear-privacy-"));
    await useTestEnv({
      EMAIL_PROVIDER: "memory",
      SMS_PROVIDER: "memory",
      WHATSAPP_PROVIDER: "memory",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: dir,
      STORAGE_LOCAL_PUBLIC_BASE: "/v1",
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

  it("exports the user's data, then deletes the account (blocked while an order is on its way)", async () => {
    const email = "privacy@example.com";
    const c = await signedInClient(t, email, { firstName: "Asha", lastName: "Rao" });
    const other = await signedInClient(t, "other@example.com", { firstName: "Other" });
    await other.post("/me/wishlist", { sku: NVY }).expect(201);

    await c.post("/me/addresses", HOME).expect(201);
    await c.post("/me/wishlist", { sku: GRA }).expect(201);
    await c.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    const cod = await placeOrder(c, checkoutBody({ paymentMethod: "cod" })).expect(201);
    const codId = cod.body.orderId as string;

    // Refill plan, paid by card.
    await c.post("/cart/items", { purchaseType: "refill", picks: [BLK, GRA, NVY] }).expect(201);
    const refill = await placeOrder(c, checkoutBody({ paymentMethod: "card" })).expect(201);
    await c
      .post(`/dev/payments/${refill.body.payment.razorpayOrderId}/capture`, { method: "card" })
      .expect(200);
    await waitFor(async () => (await c.get("/me/refill")).body.status === "active", 15_000);

    // Export.
    const exp = await c.get("/me/export").expect(200);
    expect(exp.headers["content-disposition"]).toContain("attachment");
    const data = exp.body;
    expect(data.account).toMatchObject({ email, firstName: "Asha", lastName: "Rao", hasPassword: true });
    expect(data.addresses[0]).toMatchObject({ name: HOME.name, pin: HOME.pin });
    expect(data.orders.map((o: { number: string }) => o.number)).toEqual(
      expect.arrayContaining([cod.body.number, refill.body.number]),
    );
    expect(data.wishlist.map((w: { sku: string }) => w.sku)).toEqual([GRA]);
    expect(data.refillPlans[0]).toMatchObject({ status: "active" });
    expect(data.refillPlans[0].boxes.length).toBeGreaterThan(0);
    const raw = JSON.stringify(data);
    expect(raw).not.toContain("other@example.com");
    expect(raw).not.toMatch(/"_id"|passwordHash|razorpay|idempotencyKey|"userId"/);

    // Refused while orders are on their way.
    const blocked = await c.delete("/me").send({ confirm: "DELETE", password: TEST_PASSWORD }).expect(409);
    expect(blocked.body).toMatchObject({ code: "ACCOUNT_DELETE_BLOCKED" });
    await deliver(c, codId);
    await deliver(c, refill.body.orderId);

    // Confirmation and password required.
    await c.delete("/me").send({ confirm: "yes", password: TEST_PASSWORD }).expect(400);
    const wrong = await c.delete("/me").send({ confirm: "DELETE", password: "nope-nope" }).expect(400);
    expect(wrong.body.code).toBe("INVALID_CREDENTIALS");

    // A second device stays signed in until we delete.
    const phone = client(t);
    await phone.post("/auth/login", { identifier: email, password: TEST_PASSWORD }).expect(200);

    const del = await c.delete("/me").send({ confirm: "DELETE", password: TEST_PASSWORD }).expect(200);
    expect(del.body).toEqual({ deleted: true });
    expect(String(del.headers["set-cookie"])).toMatch(/es_at=;/);
    await waitFor(() => !!MemoryInbox.lastTo(email));
    expect((MemoryInbox.lastTo(email)!.message as { subject: string }).subject).toContain("deleted");

    // Gone: no login, other sessions rejected, refresh fails.
    // The email is gone with the account: it's no longer registered.
    await client(t).post("/auth/login", { identifier: email, password: TEST_PASSWORD }).expect(404);
    await phone.get("/me").expect(401);
    await phone.post("/auth/refresh").expect(401);

    // Orders and invoices kept, contact masked.
    const kept = (await order(codId))!;
    expect(kept.contact).toEqual({ email: null, phone: "" });
    expect(kept.shippingAddress.name).toBe(HOME.name);
    expect(kept.invoice?.number).toMatch(/^SW\//);
    expect(kept.items).toHaveLength(1);

    const u = await model<User>(t.moduleRef, User.name).findById(c.userId).lean();
    expect(u).toMatchObject({ firstName: "", lastName: "", addresses: [] });
    expect(u!.email).toBeUndefined();
    expect(u!.passwordHash).toBeUndefined();
    expect(u!.deletedAt).toBeInstanceOf(Date);
    const plan = await model<RefillPlanDoc>(t.moduleRef, RefillPlanDoc.name)
      .findOne({ userId: new Types.ObjectId(c.userId) })
      .lean();
    expect(plan!.status).toBe("cancelled");

    // Idempotent: a second run is a no-op.
    await expect(
      t.moduleRef.get(PrivacyService, { strict: false }).delete(c.userId, undefined),
    ).resolves.toBeUndefined();

    // The other user is untouched.
    expect((await other.get("/me/wishlist").expect(200)).body.items).toHaveLength(1);
  });

  it("refuses while a return is open; a passwordless confirm works for accounts without one", async () => {
    const c = await signedInClient(t, "returner@example.com");
    await c.post("/cart/items", { purchaseType: "single", picks: [GRA] }).expect(201);
    const o = await placeOrder(c, checkoutBody({ paymentMethod: "cod" })).expect(201);
    await deliver(c, o.body.orderId);
    const detail = (await c.get(`/me/orders/${o.body.orderId}`).expect(200)).body;
    const line = detail.items[0];
    await c
      .post(`/me/orders/${o.body.orderId}/returns`, {
        items: [{ lineId: line.lineId, sku: line.picks[0].sku, qty: 1 }],
        reason: "too_small",
        refundTo: "store_credit",
      })
      .expect(201);
    const r = await c.delete("/me").send({ confirm: "DELETE", password: TEST_PASSWORD }).expect(409);
    expect(r.body).toMatchObject({ code: "ACCOUNT_DELETE_BLOCKED", fields: { reason: "return_open" } });

    // No password on the account (e.g. Google sign-in): the typed confirmation is enough.
    const g = await signedInClient(t, "nopass@example.com");
    await model<User>(t.moduleRef, User.name).updateOne({ _id: g.userId }, { $unset: { passwordHash: 1 } });
    await g.delete("/me").send({ confirm: "DELETE" }).expect(200);
    await g.get("/me").expect(401);
  });
});
