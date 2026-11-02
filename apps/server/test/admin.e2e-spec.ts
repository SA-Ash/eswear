import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { StaffService } from "../src/modules/admin/staff.service";
import { seed } from "./support/catalog";
import { checkoutBody, placeOrder } from "./support/checkout";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { client, type Client, signedInClient } from "./support/users";

const BLK = briefSku(5, "black", "M");

describe("admin portal", () => {
  let t: TestApp;
  let worker: TestingModule;
  let orderId: string;
  const pw = { super: "super-secret-pass", admin: "admin-secret-pass" };

  const login = async (email: string, password: string) => {
    const c = client(t);
    await c.post("/admin/auth/login", { email, password }).expect(200);
    return c;
  };

  beforeAll(async () => {
    await useTestEnv({ EMAIL_PROVIDER: "memory", SMS_PROVIDER: "memory", WHATSAPP_PROVIDER: "memory" });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
    const staff = t.moduleRef.get(StaffService);
    await staff.create({
      email: "owner@eswear.test",
      name: "Owner",
      role: "super_admin",
      password: pw.super,
    });
    await staff.create({ email: "ops@eswear.test", name: "Ops", role: "admin", password: pw.admin });

    // One placed order (COD is confirmed at once in the test rules).
    const shopper: Client = await signedInClient(t, "adm-shopper@example.com", { firstName: "Ravi" });
    await shopper.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    const res = await placeOrder(shopper, checkoutBody({ paymentMethod: "cod" })).expect(201);
    orderId = res.body.orderId;
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });

  it("needs a portal session; customers' sessions don't count", async () => {
    await client(t).get("/admin/dashboard").expect(401);
    const customer = await signedInClient(t, "adm-cust@example.com");
    await customer.get("/admin/dashboard").expect(401);
  });

  it("rejects wrong passwords with one message", async () => {
    const a = await client(t).post("/admin/auth/login", {
      email: "ops@eswear.test",
      password: "nope-nope-nope",
    });
    const b = await client(t).post("/admin/auth/login", {
      email: "nobody@eswear.test",
      password: "nope-nope-nope",
    });
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(a.body.message).toBe(b.body.message);
  });

  it("admin: operations without any money; finance and staff are 403", async () => {
    const ops = await login("ops@eswear.test", pw.admin);
    expect((await ops.get("/admin/auth/me").expect(200)).body.role).toBe("admin");

    const dash = (await ops.get("/admin/dashboard").expect(200)).body;
    expect(dash).not.toHaveProperty("money");
    expect(dash.recentOrders[0]).not.toHaveProperty("totalPaise");

    const list = (await ops.get("/admin/orders").expect(200)).body;
    expect(list.total).toBeGreaterThan(0);
    expect(list.items[0]).not.toHaveProperty("totalPaise");
    const detail = (await ops.get(`/admin/orders/${orderId}`).expect(200)).body;
    expect(detail).not.toHaveProperty("totals");
    expect(detail).not.toHaveProperty("payments");
    expect(detail.items[0]).not.toHaveProperty("totalPaise");
    expect(detail.address.name).toBeTruthy();

    const customers = (await ops.get("/admin/customers").expect(200)).body;
    expect(customers.items[0]).not.toHaveProperty("spentPaise");

    for (const path of [
      "/admin/finance",
      "/admin/pricing/sale",
      "/admin/pricing/coupons",
      "/admin/staff",
      "/admin/audit",
    ]) {
      await ops.get(path).expect(403);
    }
    await ops.post(`/admin/orders/${orderId}/refund`, { amountPaise: 100, reason: "test" }).expect(403);
    await ops.post("/admin/staff", { email: "x@eswear.test", name: "X", role: "super_admin" }).expect(403);
  });

  it("admin: adjusts stock (audited) and hides/restores/deletes reviews", async () => {
    const ops = await login("ops@eswear.test", pw.admin);
    const before = (await ops.get("/admin/inventory").expect(200)).body.items.find(
      (i: { sku: string }) => i.sku === BLK,
    );
    await ops
      .post(`/admin/inventory/${BLK}/adjust`, { delta: 5, note: "found in the warehouse" })
      .expect(204);
    const after = (await ops.get("/admin/inventory").expect(200)).body.items.find(
      (i: { sku: string }) => i.sku === BLK,
    );
    expect(after.available).toBe(before.available + 5);

    const reviewer = await signedInClient(t, "adm-rev@example.com", { firstName: "Asha" });
    const r = await reviewer
      .post("/reviews", {
        product: "shield-boxer-brief",
        rating: 2,
        title: "Spammy",
        body: "Buy cheap watches at example dot com, best prices today.",
        bought: { size: "M", inseam: 5, color: "black" },
        fit: "true",
      })
      .expect(201);
    await ops.patch(`/admin/reviews/${r.body.id}`, { status: "rejected", reason: "spam" }).expect(204);
    const rejected = (await ops.get("/admin/reviews?status=rejected").expect(200)).body.items;
    expect(rejected.map((x: { id: string }) => x.id)).toContain(r.body.id);
    await ops.delete(`/admin/reviews/${r.body.id}`).expect(204);
    await ops.delete(`/admin/reviews/${r.body.id}`).expect(404);
  });

  it("super admin: sees money, edits the sale, manages staff and reads the audit log", async () => {
    const owner = await login("owner@eswear.test", pw.super);
    const dash = (await owner.get("/admin/dashboard").expect(200)).body;
    expect(dash.money.series).toHaveLength(30);
    const detail = (await owner.get(`/admin/orders/${orderId}`).expect(200)).body;
    expect(detail.totals.total).toBeGreaterThan(0);
    expect(detail.items[0].totalPaise).toBeGreaterThan(0);

    const sale = (await owner.patch("/admin/pricing/sale", { percentOff: 30 }).expect(200)).body;
    expect(sale.percentOff).toBe(30);

    await owner
      .post("/admin/pricing/coupons", {
        code: "TEAM15",
        type: "percent",
        value: 15,
        perUserLimit: 1,
        firstOrderOnly: false,
      })
      .expect(204);
    const coupons = (await owner.get("/admin/pricing/coupons").expect(200)).body.items;
    expect(coupons.map((c: { code: string }) => c.code)).toContain("TEAM15");

    const created = (
      await owner.post("/admin/staff", { email: "new@eswear.test", name: "New", role: "admin" }).expect(201)
    ).body;
    expect(created.password).toMatch(/^\w{4}-\w{4}-\w{4}-\w{4}$/);
    const fresh = await login("new@eswear.test", created.password);
    await fresh.get("/admin/dashboard").expect(200);

    // Deactivating ends their session at once.
    await owner.patch(`/admin/staff/${created.staff.id}`, { active: false }).expect(200);
    await fresh.get("/admin/dashboard").expect(401);

    const audit = (await owner.get("/admin/audit").expect(200)).body.items.map(
      (a: { action: string }) => a.action,
    );
    expect(audit).toEqual(
      expect.arrayContaining(["inventory.adjust", "review.hide", "pricing.sale", "staff.create"]),
    );
  });

  it("the last super admin can't be demoted, and nobody can demote themselves", async () => {
    const owner = await login("owner@eswear.test", pw.super);
    const me = (await owner.get("/admin/auth/me").expect(200)).body;
    await owner.patch(`/admin/staff/${me.id}`, { role: "admin" }).expect(403);
  });

  it("changing your password signs you out", async () => {
    const ops = await login("ops@eswear.test", pw.admin);
    await ops
      .post("/admin/auth/password", { currentPassword: "wrong-password", newPassword: "another-pass-1" })
      .expect(400);
    await ops
      .post("/admin/auth/password", { currentPassword: pw.admin, newPassword: "another-pass-1" })
      .expect(204);
    await ops.get("/admin/dashboard").expect(401);
    await waitFor(
      async () =>
        (await client(t).post("/admin/auth/login", { email: "ops@eswear.test", password: "another-pass-1" }))
          .status === 200,
    );
  });

  it("access requests: anyone can ask; super admins are emailed, approve with a role or decline", async () => {
    const owner = await login("owner@eswear.test", pw.super);
    // Public form; the same reply for a known staff email (no enumeration).
    await client(t)
      .post("/admin/auth/request-access", {
        email: "Packer@Eswear.test",
        name: "Priya Packer",
        reason: "I pack orders",
      })
      .expect(202);
    await client(t)
      .post("/admin/auth/request-access", { email: "ops@eswear.test", name: "Someone" })
      .expect(202);
    await client(t)
      .post("/admin/auth/request-access", { email: "temp@eswear.test", name: "Temp Person" })
      .expect(202);

    await waitFor(() =>
      MemoryInbox.sent.some((m) => m.channel === "email" && m.message.to === "owner@eswear.test"),
    );
    expect((await owner.get("/admin/auth/me").expect(200)).body.pendingRequests).toBe(2);

    const pending = (await owner.get("/admin/staff/requests").expect(200)).body.items;
    expect(pending.map((r: { email: string }) => r.email).sort()).toEqual([
      "packer@eswear.test",
      "temp@eswear.test",
    ]);
    const packer = pending.find((r: { email: string }) => r.email === "packer@eswear.test");
    const temp = pending.find((r: { email: string }) => r.email === "temp@eswear.test");

    const ops = await login("ops@eswear.test", "another-pass-1"); // changed in the test above
    await ops.get("/admin/staff/requests").expect(403);
    await ops.post(`/admin/staff/requests/${packer.id}/approve`, { role: "admin" }).expect(403);

    const approved = (
      await owner.post(`/admin/staff/requests/${packer.id}/approve`, { role: "admin" }).expect(201)
    ).body;
    expect(approved.staff).toMatchObject({ email: "packer@eswear.test", role: "admin" });
    await (await login("packer@eswear.test", approved.password)).get("/admin/dashboard").expect(200);
    await owner.post(`/admin/staff/requests/${packer.id}/approve`, { role: "admin" }).expect(409);

    await owner.post(`/admin/staff/requests/${temp.id}/decline`).expect(204);
    expect((await owner.get("/admin/staff/requests").expect(200)).body.items).toHaveLength(0);
    const declined = (await owner.get("/admin/staff/requests?status=declined").expect(200)).body.items;
    expect(declined[0]).toMatchObject({ email: "temp@eswear.test", decidedByEmail: "owner@eswear.test" });
    await client(t)
      .post("/admin/auth/login", { email: "temp@eswear.test", password: "whatever-pass" })
      .expect(401);
  });
});
