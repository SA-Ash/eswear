import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestingModule } from "@nestjs/testing";
import sharp from "sharp";
import { briefSku } from "@eswear/shared";
import { Staff } from "../src/modules/admin/staff.schema";
import { StaffService } from "../src/modules/admin/staff.service";
import { InventoryItem } from "../src/modules/catalog/inventory.schema";
import { Product } from "../src/modules/catalog/product.schema";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { model, seed } from "./support/catalog";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { client, type Client } from "./support/users";

const mailTo = (to: string, subject: RegExp) =>
  MemoryInbox.sent.filter(
    (s) =>
      s.channel === "email" &&
      s.message.to === to &&
      subject.test((s.message as { subject?: string }).subject ?? ""),
  );

describe("admin portal: sales role, customer queries, products", () => {
  let t: TestApp;
  let worker: TestingModule;
  const sessions: Record<string, Client> = {};

  /** Ready-to-use accounts (verified email, own password): sign-in is email + password. */
  async function account(email: string, role: "sales" | "admin" | "super_admin") {
    await t.moduleRef
      .get(StaffService)
      .create({ email, name: role, role, password: `${role}-pass-123`, temporary: false });
    await model<Staff>(t.moduleRef, Staff.name).updateOne(
      { email },
      { $set: { emailVerifiedAt: new Date() } },
    );
    const c = client(t);
    const r = await c.post("/admin/auth/login", { email, password: `${role}-pass-123` }).expect(200);
    expect(r.body.signedIn).toBe(true);
    sessions[role] = c;
  }

  beforeAll(async () => {
    await useTestEnv({
      EMAIL_PROVIDER: "memory",
      SMS_PROVIDER: "memory",
      WHATSAPP_PROVIDER: "memory",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: mkdtempSync(join(tmpdir(), "eswear-admin-catalog-")),
      STORAGE_LOCAL_PUBLIC_BASE: "/v1",
    });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
    await account("sales@eswear.test", "sales");
    await account("admin@eswear.test", "admin");
    await account("super@eswear.test", "super_admin");
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });

  it("sales: orders, customers and queries; nothing higher", async () => {
    const sales = sessions.sales!;
    expect((await sales.get("/admin/auth/me").expect(200)).body.role).toBe("sales");
    for (const path of ["/admin/dashboard", "/admin/orders", "/admin/customers", "/admin/queries"])
      await sales.get(path).expect(200);
    for (const path of [
      "/admin/products",
      "/admin/inventory",
      "/admin/reviews",
      "/admin/finance",
      "/admin/pricing/sale",
      "/admin/staff",
      "/admin/audit",
    ])
      await sales.get(path).expect(403);
    await sales.post("/admin/products", {}).expect(403);
    await sales.post("/admin/orders/x/cancel", { reason: "nope" }).expect(403);
    // Admins can do what sales can, but not money / staff.
    await sessions.admin!.get("/admin/queries").expect(200);
    await sessions.admin!.get("/admin/products").expect(200);
    await sessions.admin!.get("/admin/staff").expect(403);
  });

  it("customer queries: answer by email (replies go to the team inbox), close, spam", async () => {
    await client(t)
      .post("/contact", {
        firstName: "Meera",
        lastName: "K",
        email: "meera@example.com",
        message: "Do you ship to Pune?",
      })
      .expect(200);
    const sales = sessions.sales!;
    const list = (await sales.get("/admin/queries?status=new").expect(200)).body;
    const q = list.items.find((i: { email: string }) => i.email === "meera@example.com");
    expect(q).toMatchObject({ name: "Meera K", status: "new", message: "Do you ship to Pune?" });
    expect((await sales.get("/admin/auth/me").expect(200)).body.newQueries).toBeGreaterThan(0);

    await sales.post(`/admin/queries/${q.id}/reply`, { message: "x" }).expect(400);
    const replied = (
      await sales
        .post(`/admin/queries/${q.id}/reply`, { message: "Yes! Free delivery all over India." })
        .expect(200)
    ).body;
    expect(replied).toMatchObject({
      status: "replied",
      replies: [{ message: "Yes! Free delivery all over India.", by: "sales" }],
    });
    await waitFor(() => mailTo("meera@example.com", /^Re: your message/).length === 1);
    const mail = mailTo("meera@example.com", /^Re: your message/)[0]!.message as {
      text: string;
      replyTo?: string;
    };
    expect(mail.text).toMatch(/Free delivery all over India[\s\S]*Do you ship to Pune\?/);
    expect(mail.replyTo).toBeTruthy();

    expect((await sales.patch(`/admin/queries/${q.id}`, { status: "closed" }).expect(200)).body.status).toBe(
      "closed",
    );
    expect((await sales.patch(`/admin/queries/${q.id}`, { status: "spam" }).expect(200)).body.status).toBe(
      "spam",
    );
    await sales.post(`/admin/queries/${q.id}/reply`, { message: "Hello again" }).expect(409);
    await sales.patch(`/admin/queries/${q.id}`, { status: "deleted" }).expect(400);
  });

  it("products: edit content and MRP; the shop shows it", async () => {
    const admin = sessions.admin!;
    const list = (await admin.get("/admin/products").expect(200)).body;
    const boxer = list.items.find((p: { slug: string }) => p.slug === "shield-boxer-brief");
    const before = (await client(t).get("/products/shield-boxer-brief").expect(200)).body;

    const updated = (
      await admin
        .patch(`/admin/products/${boxer.id}`, {
          name: "Shielded Boxer Brief 2.0",
          description: "New and improved.",
          mrpPaise: 139_900,
          accordions: [{ title: "Care", body: "Cold wash." }],
        })
        .expect(200)
    ).body;
    expect(updated).toMatchObject({ name: "Shielded Boxer Brief 2.0", mrpPaise: 139_900 });
    const after = (await client(t).get("/products/shield-boxer-brief").expect(200)).body;
    expect(after).toMatchObject({
      name: "Shielded Boxer Brief 2.0",
      mrpPaise: 139_900,
      description: "New and improved.",
    });
    expect(after.mrpPaise).not.toBe(before.mrpPaise);
    await admin.patch(`/admin/products/${boxer.id}`, { mrpPaise: 50 }).expect(400);
  });

  it("products: colours / sizes on and off sale, and adding new ones (with stock rows)", async () => {
    const admin = sessions.admin!;
    const id = (await admin.get("/admin/products").expect(200)).body.items.find(
      (p: { slug: string }) => p.slug === "shield-long-brief",
    ).id;
    const sku = briefSku(7, "navy", "M");
    const off = (
      await admin.put(`/admin/products/${id}/variants`, { variants: [{ sku, active: false }] }).expect(200)
    ).body;
    expect(off.variants.find((v: { sku: string }) => v.sku === sku).active).toBe(false);
    await admin
      .put(`/admin/products/${id}/variants`, { variants: [{ sku: "NOPE-1-X-M", active: true }] })
      .expect(400);

    // Remove XXL everywhere and add it back as new SKUs exist already → 400; a fresh size works.
    await admin.post(`/admin/products/${id}/variants`, { colors: ["navy"], sizes: ["M"] }).expect(400);
    const p = await model<Product>(t.moduleRef, Product.name).findById(id).lean();
    await model<Product>(t.moduleRef, Product.name).updateOne(
      { _id: id },
      { $set: { variants: p!.variants.filter((v) => v.size !== "XS") } },
    );
    const added = (
      await admin.post(`/admin/products/${id}/variants`, { colors: ["sand"], sizes: ["XS"] }).expect(201)
    ).body;
    // Back on sale; its stock row (kept from before) is reused, never reset.
    expect(added.variants.find((v: { sku: string }) => v.sku === briefSku(7, "sand", "XS"))).toMatchObject({
      active: true,
    });
    expect(
      await model<InventoryItem>(t.moduleRef, InventoryItem.name).exists({ sku: briefSku(7, "sand", "XS") }),
    ).toBeTruthy();
  });

  it("products: a new style starts hidden, takes a photo, then goes on sale", async () => {
    const admin = sessions.admin!;
    const created = (
      await admin
        .post("/admin/products", {
          name: "Shielded Sport Brief",
          styleCode: "SSP",
          inseam: 5,
          description: "For the gym.",
          mrpPaise: 149_900,
          colors: ["black", "navy"],
          sizes: ["M", "L"],
        })
        .expect(201)
    ).body;
    expect(created).toMatchObject({ slug: "shielded-sport-brief", active: false, kind: "brief" });
    expect(created.variants.map((v: { sku: string }) => v.sku).sort()).toEqual([
      "SSP-5-BLK-L",
      "SSP-5-BLK-M",
      "SSP-5-NVY-L",
      "SSP-5-NVY-M",
    ]);
    await admin
      .post("/admin/products", {
        name: "Another",
        styleCode: "ssp",
        inseam: 5,
        mrpPaise: 100_000,
        colors: ["black"],
        sizes: ["M"],
      })
      .expect(409);
    await client(t).get("/products/shielded-sport-brief").expect(404); // hidden

    // Photo: presign → PUT → attach (processed to WebP, served publicly).
    const img = await sharp({ create: { width: 2600, height: 2000, channels: 3, background: "#223344" } })
      .jpeg()
      .toBuffer();
    const presign = (
      await admin
        .post("/admin/products/images/presign", { contentType: "image/jpeg", size: img.length })
        .expect(201)
    ).body;
    await admin.agent.put(presign.uploadUrl).set("Content-Type", "image/jpeg").send(img).expect(200);
    await sessions
      .sales!.post(`/admin/products/${created.id}/images`, { key: presign.key, alt: "x" })
      .expect(403);
    const withPhoto = (
      await admin
        .post(`/admin/products/${created.id}/images`, { key: presign.key, alt: "Front", color: "black" })
        .expect(201)
    ).body;
    expect(withPhoto.images).toHaveLength(1);
    const url = withPhoto.images[0].url as string;
    expect(url).toMatch(/^\/api\/v1\/media\/catalog\/[a-f0-9]{24}\/[a-f0-9-]{36}\.webp$/);
    const served = await t
      .http()
      .get(url.replace(/^\/api/, ""))
      .expect(200);
    expect(served.headers["content-type"]).toBe("image/webp");
    expect(served.headers["cache-control"]).toMatch(/immutable/);
    expect((await sharp(served.body as Buffer).metadata()).width).toBe(2000);
    await t.http().get("/v1/media/catalog/../../etc/passwd").expect(404);

    // Show it: the shop lists it with the photo.
    await admin.patch(`/admin/products/${created.id}`, { active: true }).expect(200);
    const shop = (await client(t).get("/products/shielded-sport-brief").expect(200)).body;
    expect(shop).toMatchObject({ name: "Shielded Sport Brief", mrpPaise: 149_900 });
    expect(shop.images[0].url).toBe(url);

    // Sale prices: only super admins put a product in the launch sale.
    expect(shop.sale).toBeNull();
    await admin.put(`/admin/products/${created.id}/sale`, { inSale: true }).expect(403);
    const inSale = (
      await sessions.super_admin!.put(`/admin/products/${created.id}/sale`, { inSale: true }).expect(200)
    ).body;
    expect(inSale.inSale).toBe(true);
    expect((await client(t).get("/products/shielded-sport-brief").expect(200)).body.sale).not.toBeNull();

    // Removing the photo deletes it.
    await admin.put(`/admin/products/${created.id}/images`, { images: [] }).expect(200);
    await t
      .http()
      .get(url.replace(/^\/api/, ""))
      .expect(404);
  });
});
