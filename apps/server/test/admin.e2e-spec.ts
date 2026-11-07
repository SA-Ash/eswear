import type { TestingModule } from "@nestjs/testing";
import { Types } from "mongoose";
import { briefSku } from "@eswear/shared";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { StaffService } from "../src/modules/admin/staff.service";
import { InventoryItem } from "../src/modules/catalog/inventory.schema";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { User } from "../src/modules/users/user.schema";
import { MockPaymentProvider } from "../src/modules/payments/mock.provider";
import { model, seed } from "./support/catalog";
import { captured, checkoutBody, placeOrder, razorpayWebhook } from "./support/checkout";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { client, type Client, signedInClient } from "./support/users";

const BLK = briefSku(5, "black", "M");
/** The token from the newest portal link emailed to `to` (and forgets those emails). */
async function linkFor(to: string): Promise<string> {
  const find = () =>
    MemoryInbox.sent
      .filter((s) => s.channel === "email" && s.message.to === to)
      .map((s) => /\/admin\/[a-z-]+\?token=([\w-]+)/.exec((s.message as { text?: string }).text ?? "")?.[1])
      .filter(Boolean)
      .at(-1);
  await waitFor(() => !!find());
  const token = find()!;
  MemoryInbox.sent = MemoryInbox.sent.filter(
    (s) => !(s.message.to === to && /token=/.test((s.message as { text?: string }).text ?? "")),
  );
  return token;
}
const mailTo = (to: string, subject: RegExp) =>
  MemoryInbox.sent.filter(
    (s) =>
      s.channel === "email" &&
      s.message.to === to &&
      subject.test((s.message as { subject?: string }).subject ?? ""),
  );

describe("admin portal", () => {
  let t: TestApp;
  let worker: TestingModule;
  let orderId: string;
  const pw = { super: "super-secret-pass", admin: "admin-secret-pass" };

  // Sign-in is password + emailed link; sessions are reused per email+password
  // (each sign-in sends a code, and codes per address are rate limited).
  const sessions = new Map<string, Client>();
  const login = async (email: string, password: string) => {
    const key = `${email}\n${password}`;
    const cached = sessions.get(key);
    if (cached && (await cached.get("/admin/auth/me")).status === 200) return cached;
    const c = client(t);
    const step1 = await c.post("/admin/auth/login", { email, password }).expect(200);
    if (!step1.body.signedIn) {
      // First sign-in for an unverified email: finish with the emailed link.
      expect(step1.body).toMatchObject({ linkSent: true });
      expect(step1.body.email).not.toBe(email); // masked
      await c.post("/admin/auth/link", { token: await linkFor(email) }).expect(200);
    }
    sessions.set(key, c);
    return c;
  };

  const staffWithPassword = (email: string, password: string) =>
    t.moduleRef
      .get(StaffService)
      .create({ email, name: email.split("@")[0]!, role: "admin", password, temporary: false });

  /** First sign-in with a temporary password: emailed link → new password (twice) → signed in. */
  const activate = async (email: string, temporaryPassword: string, newPassword: string) => {
    const c = client(t);
    const r = await c.post("/admin/auth/login", { email, password: temporaryPassword }).expect(200);
    expect(r.body).toMatchObject({ linkSent: true, setPassword: true });
    await c.get("/admin/dashboard").expect(401); // no session on a temporary password
    await c
      .post("/admin/auth/password/set", {
        token: await linkFor(email),
        password: newPassword,
        confirmPassword: newPassword,
      })
      .expect(200);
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
      temporary: false,
    });
    await staff.create({
      email: "ops@eswear.test",
      name: "Ops",
      role: "admin",
      password: pw.admin,
      temporary: false,
    });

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

  it("first sign-in needs the emailed link; after that, email + password is enough", async () => {
    await staffWithPassword("twofa@eswear.test", "twofa-secret-pass");
    const c = client(t);
    const first = await c
      .post("/admin/auth/login", { email: "twofa@eswear.test", password: "twofa-secret-pass" })
      .expect(200);
    expect(first.body).toEqual({ linkSent: true, email: "tw***@eswear.test", setPassword: false });
    await c.get("/admin/dashboard").expect(401); // not signed in yet
    const token = await linkFor("twofa@eswear.test");
    await c.post("/admin/auth/link", { token: "x".repeat(43) }).expect(400);
    await c.post("/admin/auth/link", { token: "bad token!" }).expect(400);
    // The link signs in whichever browser opens it (e.g. the phone's mail app) …
    const phone = client(t);
    const r = await phone.post("/admin/auth/link", { token }).expect(200);
    expect(r.body).toMatchObject({ kind: "login", email: "twofa@eswear.test" });
    await phone.get("/admin/dashboard").expect(200);
    // … once.
    await c.post("/admin/auth/link", { token }).expect(400);
    // The email is verified now: the next sign-in is immediate, no email.
    const before = MemoryInbox.sent.length;
    const again = await client(t)
      .post("/admin/auth/login", { email: "twofa@eswear.test", password: "twofa-secret-pass" })
      .expect(200);
    expect(again.body).toMatchObject({ signedIn: true, email: "twofa@eswear.test", role: "admin" });
    await new Promise((res) => setTimeout(res, 300));
    expect(MemoryInbox.sent.length).toBe(before);
  });

  it("an unverified account can ask for its sign-in link again", async () => {
    await staffWithPassword("resend@eswear.test", "resend-secret-pass");
    const c = client(t);
    await c
      .post("/admin/auth/login", { email: "resend@eswear.test", password: "resend-secret-pass" })
      .expect(200);
    await linkFor("resend@eswear.test");
    await c.post("/admin/auth/login/resend").expect(200);
    await c.post("/admin/auth/link", { token: await linkFor("resend@eswear.test") }).expect(200);
    await c.get("/admin/dashboard").expect(200);
    await client(t).post("/admin/auth/login/resend").expect(401); // no password entered here
  });

  it("new accounts: temporary password → emailed link → new password (twice) replaces it", async () => {
    const owner = await login("owner@eswear.test", pw.super);
    const created = (
      await owner
        .post("/admin/staff", { email: "invitee@eswear.test", name: "Invitee", role: "admin" })
        .expect(201)
    ).body;
    expect(created.staff).toMatchObject({ email: "invitee@eswear.test" });
    const temp = created.temporaryPassword as string;
    expect(temp).toMatch(/^\w{4}-\w{4}-\w{4}-\w{4}$/);

    // Signing in with the temporary password gives no session, only an emailed link.
    const c = client(t);
    const r = await c.post("/admin/auth/login", { email: "invitee@eswear.test", password: temp }).expect(200);
    expect(r.body).toMatchObject({ linkSent: true, setPassword: true });
    await c.get("/admin/dashboard").expect(401);
    const token = await linkFor("invitee@eswear.test");
    const mismatch = await c
      .post("/admin/auth/password/set", {
        token,
        password: "invitee-pass-1",
        confirmPassword: "invitee-pass-2",
      })
      .expect(400);
    expect(mismatch.body.fields.confirmPassword).toMatch(/don't match/);
    await c
      .post("/admin/auth/password/set", { token, password: "short", confirmPassword: "short" })
      .expect(400);
    await c
      .post("/admin/auth/password/set", {
        token,
        password: "invitee-pass-1",
        confirmPassword: "invitee-pass-1",
      })
      .expect(200);
    await c.get("/admin/dashboard").expect(200);
    await client(t)
      .post("/admin/auth/password/set", {
        token,
        password: "invitee-pass-9",
        confirmPassword: "invitee-pass-9",
      })
      .expect(400); // used

    // The temporary password is gone; the new one signs in directly (no email).
    await client(t).post("/admin/auth/login", { email: "invitee@eswear.test", password: temp }).expect(401);
    const direct = await client(t)
      .post("/admin/auth/login", { email: "invitee@eswear.test", password: "invitee-pass-1" })
      .expect(200);
    expect(direct.body).toMatchObject({ signedIn: true });
  });

  it("the new password can't be the temporary one", async () => {
    const owner = await login("owner@eswear.test", pw.super);
    const { temporaryPassword } = (
      await owner.post("/admin/staff", { email: "same@eswear.test", name: "Same", role: "admin" }).expect(201)
    ).body;
    const c = client(t);
    await c.post("/admin/auth/login", { email: "same@eswear.test", password: temporaryPassword }).expect(200);
    const r = await c
      .post("/admin/auth/password/set", {
        token: await linkFor("same@eswear.test"),
        password: temporaryPassword,
        confirmPassword: temporaryPassword,
      })
      .expect(400);
    expect(r.body.message).toMatch(/new password/);
  });

  it("super admin reset: a new temporary password; the old one and their sessions stop at once", async () => {
    const owner = await login("owner@eswear.test", pw.super);
    await staffWithPassword("resetme@eswear.test", "resetme-pass-1");
    const victim = await login("resetme@eswear.test", "resetme-pass-1");
    const id = (await victim.get("/admin/auth/me").expect(200)).body.id;
    const r = (await owner.post(`/admin/staff/${id}/reset-password`).expect(201)).body;
    expect(r.temporaryPassword).toMatch(/^\w{4}-\w{4}-\w{4}-\w{4}$/);
    await victim.get("/admin/dashboard").expect(401);
    await client(t)
      .post("/admin/auth/login", { email: "resetme@eswear.test", password: "resetme-pass-1" })
      .expect(401);
    const back = await activate("resetme@eswear.test", r.temporaryPassword, "resetme-pass-2");
    await back.get("/admin/dashboard").expect(200);
  });

  it("forgot password: same reply for anyone; a reset link ends old sessions", async () => {
    await staffWithPassword("forgetful@eswear.test", "forgetful-pass-1");
    const old = await login("forgetful@eswear.test", "forgetful-pass-1");
    await client(t).post("/admin/auth/password/forgot", { email: "nobody@eswear.test" }).expect(202);
    await client(t).post("/admin/auth/password/forgot", { email: "Forgetful@eswear.test" }).expect(202);
    const token = await linkFor("forgetful@eswear.test");
    const c = client(t);
    await c
      .post("/admin/auth/password/set", {
        token,
        password: "forgetful-pass-2",
        confirmPassword: "forgetful-pass-2",
      })
      .expect(200);
    await old.get("/admin/dashboard").expect(401);
    await client(t)
      .post("/admin/auth/login", { email: "forgetful@eswear.test", password: "forgetful-pass-1" })
      .expect(401);
    await login("forgetful@eswear.test", "forgetful-pass-2");
  });

  it("locks an email after 5 wrong passwords, known or not", async () => {
    await staffWithPassword("locked@eswear.test", "locked-secret-pass");
    for (const email of ["locked@eswear.test", "ghost@eswear.test"]) {
      for (let i = 0; i < 5; i++)
        await client(t)
          .post("/admin/auth/login", { email, password: `wrong-pass-${i}` })
          .expect(401);
      const r = await client(t)
        .post("/admin/auth/login", { email, password: "locked-secret-pass" })
        .expect(429);
      expect(r.body.message).toMatch(/Too many wrong passwords/);
    }
  });

  it("rejects NoSQL operators in the login body", async () => {
    const r = await client(t).post("/admin/auth/login", {
      email: { $ne: null },
      password: { $ne: null },
    });
    expect(r.status).toBe(400); // operators stripped → {} → fails validation, never reaches Mongo
  });

  it("changing your email needs your password and a link opened from both the old and the new address", async () => {
    await staffWithPassword("mover@eswear.test", "mover-secret-pass");
    const me = await login("mover@eswear.test", "mover-secret-pass");

    await me.post("/admin/auth/email", { newEmail: "moved@eswear.test", password: "wrong" }).expect(400);
    await me
      .post("/admin/auth/email", { newEmail: "owner@eswear.test", password: "mover-secret-pass" })
      .expect(409);
    const start = await me
      .post("/admin/auth/email", { newEmail: "Moved@Eswear.test", password: "mover-secret-pass" })
      .expect(200);
    expect(start.body).toMatchObject({ next: "moved@eswear.test" });
    const current = await linkFor("mover@eswear.test");
    const next = await linkFor("moved@eswear.test");

    // One side alone changes nothing.
    const half = await client(t).post("/admin/auth/link", { token: next }).expect(200);
    expect(half.body).toEqual({ kind: "email_change", done: false, email: "moved@eswear.test" });
    expect((await me.get("/admin/auth/me").expect(200)).body.email).toBe("mover@eswear.test");
    await client(t).post("/admin/auth/link", { token: next }).expect(400); // used

    const done = await client(t).post("/admin/auth/link", { token: current }).expect(200);
    expect(done.body).toEqual({ kind: "email_change", done: true, email: "moved@eswear.test" });

    // Every session ended; the old address is told.
    await me.get("/admin/dashboard").expect(401);
    await waitFor(() =>
      MemoryInbox.sent.some(
        (m) =>
          m.channel === "email" &&
          m.message.to === "mover@eswear.test" &&
          /email was changed/.test((m.message as { subject?: string }).subject ?? ""),
      ),
    );
    // Sign-in now uses the new address (and its link goes there).
    await client(t)
      .post("/admin/auth/login", { email: "mover@eswear.test", password: "mover-secret-pass" })
      .expect(401);
    await login("moved@eswear.test", "mover-secret-pass");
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

    // Phone sign-ups have no name on the profile: checkout fills it from the delivery name.
    const nameless = await signedInClient(t, "adm-noname@example.com");
    const users = model<User>(t.moduleRef, User.name);
    await users.updateOne({ _id: nameless.userId }, { $unset: { firstName: 1, lastName: 1 } });
    await nameless.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    await placeOrder(
      nameless,
      checkoutBody({
        paymentMethod: "cod",
        contact: { email: "adm-noname@example.com", phone: "9876543210" },
      }),
    ).expect(201);
    expect(await users.findById(nameless.userId).lean()).toMatchObject({
      firstName: "Marcus",
      lastName: "Kade",
    });
    const found = (await ops.get("/admin/customers?q=Kade").expect(200)).body;
    expect(found.items.map((c: { name: string }) => c.name)).toContain("Marcus Kade");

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

  it("customer pop-up: details and the latest four orders; only a super admin can delete the account", async () => {
    const ops = await login("ops@eswear.test", pw.admin);
    const owner = await login("owner@eswear.test", pw.super);
    const buyer = await signedInClient(t, "adm-delete-me@example.com");
    await buyer.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    await placeOrder(
      buyer,
      checkoutBody({
        paymentMethod: "cod",
        contact: { email: "adm-delete-me@example.com", phone: "9876500011" },
      }),
    ).expect(201);

    const id = String(buyer.userId);
    const seen = (await ops.get(`/admin/customers/${id}`).expect(200)).body;
    expect(seen).toMatchObject({ email: "adm-delete-me@example.com", orders: expect.any(Number) });
    expect(seen.recentOrders.length).toBeLessThanOrEqual(4);
    expect(seen.recentOrders[0]).not.toHaveProperty("totalPaise");
    expect((await owner.get(`/admin/customers/${id}`).expect(200)).body.recentOrders[0]).toHaveProperty(
      "totalPaise",
    );

    await ops.delete(`/admin/customers/${id}`).expect(403);
    // A COD order still to be shipped blocks deletion.
    const blocked = await owner.delete(`/admin/customers/${id}`).expect(409);
    expect(blocked.body.code).toBe("ACCOUNT_DELETE_BLOCKED");

    await model<OrderDoc>(t.moduleRef, OrderDoc.name).updateMany(
      { userId: new Types.ObjectId(id) },
      { $set: { status: "delivered" } },
    );
    await owner.delete(`/admin/customers/${id}`).expect(204);
    await ops.get(`/admin/customers/${id}`).expect(404);
    const list = (await ops.get("/admin/customers?q=adm-delete-me").expect(200)).body;
    expect(list.total).toBe(0);
    const audit = (await owner.get("/admin/audit").expect(200)).body.items;
    expect(audit[0]).toMatchObject({ action: "customer.deleted", target: id });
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
    const fresh = await activate("new@eswear.test", created.temporaryPassword, "new-person-pass");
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

  it("we deliver ourselves: staff mark orders shipped / delivered and the customer is messaged", async () => {
    const ops = await login("ops@eswear.test", pw.admin);
    const shopper = await signedInClient(t, "adm-deliver@example.com", { firstName: "Asha" });
    await shopper.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    const placed = await placeOrder(
      shopper,
      checkoutBody({
        paymentMethod: "cod",
        contact: { email: "adm-deliver@example.com", phone: "9876543210" },
      }),
    ).expect(201);
    const id = placed.body.orderId as string;
    const statusOf = async () => (await ops.get(`/admin/orders/${id}`).expect(200)).body.status;
    await waitFor(async () => ["paid", "processing"].includes(await statusOf()));

    await ops.post(`/admin/orders/${id}/status`, { status: "out_for_delivery" }).expect(204); // via shipped
    expect(await statusOf()).toBe("out_for_delivery");
    await ops.post(`/admin/orders/${id}/status`, { status: "shipped" }).expect(409); // can't go back
    await ops.post(`/admin/orders/${id}/status`, { status: "delivered" }).expect(204);
    expect(await statusOf()).toBe("delivered");
    await waitFor(() => mailTo("adm-deliver@example.com", /delivered/).length === 1);
    // Delivered orders can't be cancelled.
    const owner = await login("owner@eswear.test", pw.super);
    await owner.post(`/admin/orders/${id}/cancel`, { reason: "too late" }).expect(409);
  });

  it("super admin cancels a paid order: stock back, full refund, customer told", async () => {
    const ops = await login("ops@eswear.test", pw.admin);
    const owner = await login("owner@eswear.test", pw.super);
    const inv = model<InventoryItem>(t.moduleRef, InventoryItem.name);
    const shopper = await signedInClient(t, "adm-cancel@example.com", { firstName: "Kiran" });
    await shopper.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    const placed = await placeOrder(
      shopper,
      checkoutBody({
        paymentMethod: "upi",
        contact: { email: "adm-cancel@example.com", phone: "9876543210" },
      }),
    ).expect(201);
    const id = placed.body.orderId as string;
    await razorpayWebhook(
      t,
      "payment.captured",
      captured(placed.body.payment.razorpayOrderId, placed.body.total),
    ).expect(200);
    await waitFor(async () =>
      ["paid", "processing"].includes((await owner.get(`/admin/orders/${id}`).expect(200)).body.status),
    );
    const before = (await inv.findOne({ sku: BLK }).lean())!.available;

    await ops.post(`/admin/orders/${id}/cancel`, { reason: "Customer asked" }).expect(403); // super admin only
    const res = await owner.post(`/admin/orders/${id}/cancel`, { reason: "Customer asked" }).expect(200);
    expect(res.body.refundedPaise).toBe(placed.body.total);
    expect(MockPaymentProvider.refunds.at(-1)).toMatchObject({ amountPaise: placed.body.total });

    const detail = (await owner.get(`/admin/orders/${id}`).expect(200)).body;
    expect(detail.status).toBe("cancelled");
    expect(detail.totals.refunded).toBe(placed.body.total);
    expect((await inv.findOne({ sku: BLK }).lean())!.available).toBe(before + 1);
    await waitFor(() => mailTo("adm-cancel@example.com", /cancelled/).length === 1);
    await owner.post(`/admin/orders/${id}/cancel`, { reason: "again" }).expect(409);
  });

  it("order history: download as CSV, import rows onto our orders or into the archive", async () => {
    const ops = await login("ops@eswear.test", pw.admin);
    const owner = await login("owner@eswear.test", pw.super);
    const { number } = (await owner.get(`/admin/orders/${orderId}`).expect(200)).body;

    const opsCsv = await ops.get("/admin/orders/export").expect(200);
    expect(opsCsv.headers["content-type"]).toMatch(/text\/csv/);
    expect(opsCsv.headers["content-disposition"]).toMatch(/attachment; filename="eswear-orders-/);
    expect(opsCsv.text.split("\r\n")[0]).not.toMatch(/total/); // no money for admins
    expect(opsCsv.text).toContain(number);
    const ownerCsv = await owner.get(`/admin/orders/export?q=${number}`).expect(200);
    expect(ownerCsv.text.split("\r\n")[0]).toMatch(/payment_method,total,refunded/);
    expect(ownerCsv.text.trim().split("\r\n")).toHaveLength(2);

    const csv = [
      "order_number,status,awb,courier,address",
      `${number},PICKUP EXCEPTION,90717067722,Blue Dart Air,"Flat 1, Road 2"`,
      "ES-90001,DELIVERED,,,Old system order",
      ",NEW,,,no number",
    ].join("\n");
    await ops.post("/admin/orders/import", { source: "shiprocket", csv }).expect(403);
    const res = (await owner.post("/admin/orders/import", { source: "shiprocket", csv }).expect(200)).body;
    expect(res).toMatchObject({
      rows: 3,
      matched: [number],
      archived: ["ES-90001"],
      skipped: [{ row: 4, reason: "no order number" }],
    });
    // Re-importing the same source replaces, never duplicates.
    await owner.post("/admin/orders/import", { source: "shiprocket", csv }).expect(200);

    const detail = (await ops.get(`/admin/orders/${orderId}`).expect(200)).body;
    expect(detail.imported).toHaveLength(1);
    expect(detail.imported[0]).toMatchObject({
      source: "shiprocket",
      fields: { status: "PICKUP EXCEPTION", awb: "90717067722", address: "Flat 1, Road 2" },
    });
    expect(detail.status).not.toBe("PICKUP EXCEPTION"); // our own data is untouched

    const archive = (await ops.get("/admin/orders/archive").expect(200)).body;
    expect(archive.total).toBe(1);
    expect(archive.items[0]).toMatchObject({ number: "ES-90001", source: "shiprocket" });
    const archiveCsv = await ops.get("/admin/orders/archive/export").expect(200);
    expect(archiveCsv.text).toMatch(/^source,imported_at,order_number,status,awb,courier,address/);
    expect(archiveCsv.text).toContain("Old system order");

    await owner.post("/admin/orders/import", { source: "x", csv: "status\nNEW" }).expect(400);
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
    await login("ops@eswear.test", "another-pass-1");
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
    const packerBrowser = await activate("packer@eswear.test", approved.temporaryPassword, "packer-pass-12");
    await packerBrowser.get("/admin/dashboard").expect(200);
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
