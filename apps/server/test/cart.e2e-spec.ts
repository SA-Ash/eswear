import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { MongoTx } from "../src/infra/mongo/mongo-tx.service";
import { CartService } from "../src/modules/cart/cart.service";
import { WASH_BAG_SKU } from "../src/modules/catalog/catalog.seed";
import { Product } from "../src/modules/catalog/product.schema";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { model, seed, setStock } from "./support/catalog";
import { createTestApp, createTestWorker, type TestApp, useTestEnv } from "./support/create-test-app";
import { client, type Client, signedInClient } from "./support/users";

const BLK = briefSku(5, "black", "M");
const GRA = briefSku(5, "graphite", "M");
const NVY = briefSku(5, "navy", "M");
const OUT = briefSku(5, "black", "XXL"); // seeded out of stock
const rupees = (p: number) => p / 100;

describe("T10 cart & wishlist", () => {
  let t: TestApp;
  let worker: TestingModule;
  let n = 0;
  const newUser = () => signedInClient(t, `cart${++n}@example.com`);
  const total = (body: { quote: { totals: { total: number } } }) => rupees(body.quote.totals.total);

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

  describe("cart", () => {
    let c: Client & { userId: string };
    beforeAll(async () => {
      c = await newUser();
    });

    it("starts empty and needs a session", async () => {
      const { body } = await c.get("/cart").expect(200);
      expect(body).toMatchObject({
        items: [],
        count: 0,
        couponCode: null,
        warnings: [],
        quote: { totals: { total: 0 } },
      });
      await client(t).get("/cart").expect(401);
      await client(t)
        .post("/cart/items", { purchaseType: "single", picks: [BLK] })
        .expect(401);
    });

    it("builds the screen-04 cart: mixed 3-pack Refill box + wash bag = ₹2,491", async () => {
      const box = await c.post("/cart/items", { purchaseType: "refill", picks: [BLK, GRA, NVY] }).expect(201);
      expect(box.body.items[0]).toMatchObject({
        purchaseType: "refill",
        picks: [BLK, GRA, NVY],
        qty: 1,
        refillFrequencyMonths: 4,
      });
      const { body } = await c
        .post("/cart/items", { purchaseType: "single", picks: [WASH_BAG_SKU] })
        .expect(201);
      expect(body.count).toBe(2);
      expect(total(body)).toBe(2491);
      expect(body.quote.lines.map((l: { id: string }) => l.id)).toEqual(
        body.items.map((i: { id: string }) => i.id),
      );
      expect(body.quote.codAllowed).toBe(false);
      expect((await c.get("/cart/count").expect(200)).body).toEqual({ count: 2 });
    });

    it("prices the cart for checkout options; COD with Refill falls back to prepaid", async () => {
      const express = await c.get("/cart?delivery=express").expect(200);
      expect(express.body.quote.delivery).toMatchObject({ method: "express", fee: 9_900 });
      expect(total(express.body)).toBe(2590);
      const cod = await c.get("/cart?paymentMethod=cod").expect(200);
      expect(cod.body.quote).toMatchObject({ paymentMethod: "prepaid", codAllowed: false });
      await c.get("/cart?delivery=drone").expect(400);
    });

    it("merges identical items (picks in any order) and updates quantity, frequency and picks", async () => {
      const again = await c
        .post("/cart/items", { purchaseType: "refill", picks: [NVY, BLK, GRA] })
        .expect(201);
      const box = again.body.items.find((i: { purchaseType: string }) => i.purchaseType === "refill");
      expect(again.body.items).toHaveLength(2);
      expect(box.qty).toBe(2);

      const freq = await c.patch(`/cart/items/${box.id}`, { qty: 1, refillFrequencyMonths: 6 }).expect(200);
      expect(freq.body.items.find((i: { id: string }) => i.id === box.id)).toMatchObject({
        qty: 1,
        refillFrequencyMonths: 6,
      });
      await c.patch(`/cart/items/${box.id}`, { refillFrequencyMonths: 5 }).expect(400);

      const bag = again.body.items.find((i: { purchaseType: string }) => i.purchaseType === "single");
      await c.patch(`/cart/items/${bag.id}`, { refillFrequencyMonths: 2 }).expect(400);

      const repick = await c.patch(`/cart/items/${box.id}`, { picks: [BLK, BLK, BLK] }).expect(200);
      expect(repick.body.items.find((i: { id: string }) => i.id === box.id).picks).toEqual([BLK, BLK, BLK]);
      await c.patch(`/cart/items/${box.id}`, { picks: [briefSku(3, "black", "M"), BLK, BLK] }).expect(400); // mixed styles
      await c.patch(`/cart/items/${box.id}`, { picks: [BLK, GRA, NVY] }).expect(200);
    });

    it("rejects bad shapes, unknown SKUs and frequencies on one-time items", async () => {
      await c.post("/cart/items", { purchaseType: "pack3", picks: [BLK] }).expect(400);
      // A 3-pack is one of each colour in one size.
      await c.post("/cart/items", { purchaseType: "pack3", picks: [BLK, BLK, BLK] }).expect(400);
      await c.post("/cart/items", { purchaseType: "pack3", picks: [BLK, GRA, GRA] }).expect(400);
      await c
        .post("/cart/items", { purchaseType: "pack3", picks: [BLK, GRA, briefSku(5, "navy", "L")] })
        .expect(400);
      await c.post("/cart/items", { purchaseType: "refill", picks: [WASH_BAG_SKU] }).expect(400);
      await c.post("/cart/items", { purchaseType: "single", picks: ["SBB-5-RED-M"] }).expect(400);
      await c
        .post("/cart/items", { purchaseType: "single", picks: [BLK], refillFrequencyMonths: 4 })
        .expect(400);
      await c.post("/cart/items", { purchaseType: "single", picks: [BLK], qty: 11 }).expect(400);
    });

    it("applies and removes a coupon; a bad one is refused with a field error", async () => {
      const bad = await c.post("/cart/coupon", { code: "NOPE" }).expect(400);
      expect(bad.body).toMatchObject({
        code: "COUPON_INVALID",
        fields: { couponCode: "NOPE isn't a valid code" },
      });
      const ok = await c.post("/cart/coupon", { code: "shield10" }).expect(200);
      expect(ok.body.couponCode).toBe("SHIELD10");
      expect(total(ok.body)).toBe(2242);
      const off = await c.delete("/cart/coupon").expect(200);
      expect([off.body.couponCode, total(off.body)]).toEqual([null, 2491]);
    });

    it("checks stock softly, counting every pick", async () => {
      const u = await newUser();
      const sku = briefSku(7, "navy", "S");
      await setStock(t.moduleRef, sku, 4);
      await u
        .post("/cart/items", {
          purchaseType: "pack3",
          picks: [briefSku(7, "black", "S"), briefSku(7, "graphite", "S"), sku],
        })
        .expect(201);
      const tooMany = await u
        .post("/cart/items", { purchaseType: "single", picks: [sku], qty: 4 })
        .expect(409);
      expect(tooMany.body).toMatchObject({ code: "OUT_OF_STOCK", fields: { [sku]: "Only 4 left" } });
      await u.post("/cart/items", { purchaseType: "single", picks: [sku], qty: 2 }).expect(201);
      await u.post("/cart/items", { purchaseType: "single", picks: [OUT] }).expect(409);

      // Stock drops after it was added: the cart shows a warning instead of failing.
      await setStock(t.moduleRef, sku, 2);
      const { body } = await u.get("/cart").expect(200);
      // Both lines (the 3-pack and the singles) ask for Navy S.
      expect(body.warnings).toHaveLength(2);
      for (const w of body.warnings) {
        expect(w).toMatchObject({
          sku,
          code: "low_stock",
          message: "Only 2 left of Shielded Long Brief Navy S",
        });
      }
    });

    it("leaves discontinued items out of the quote with a warning", async () => {
      const u = await newUser();
      const sku = briefSku(3, "sand", "S");
      await u.post("/cart/items", { purchaseType: "single", picks: [sku] }).expect(201);
      await u.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
      await model(t.moduleRef, Product.name).updateOne(
        { slug: "shield-trunk", "variants.sku": sku },
        { $set: { "variants.$.active": false } },
      );
      const { body } = await u.get("/cart").expect(200);
      expect(body.items.map((i: { available: boolean }) => i.available)).toEqual([false, true]);
      expect(body.warnings[0]).toMatchObject({ code: "unavailable" });
      expect(total(body)).toBe(978);
      const checkout = await t.moduleRef.get(CartService).toCheckoutLines(u.userId);
      expect(checkout.lines).toHaveLength(1);
      expect(checkout.unavailable).toEqual([body.items[0].id]);
      await model(t.moduleRef, Product.name).updateOne(
        { slug: "shield-trunk", "variants.sku": sku },
        { $set: { "variants.$.active": true } },
      );
    });

    it("gives checkout its lines and clears inside a transaction", async () => {
      const cart = t.moduleRef.get(CartService);
      const lines = await cart.toCheckoutLines(c.userId);
      expect(lines).toMatchObject({ couponCode: null, unavailable: [] });
      expect(lines.lines.map((l) => [l.purchaseType, l.picks.length, l.refillFrequencyMonths])).toEqual([
        ["refill", 3, 6],
        ["single", 1, null],
      ]);
      await t.moduleRef.get(MongoTx).run((s) => cart.clear(s, c.userId));
      expect((await c.get("/cart/count")).body.count).toBe(0);
    });
  });

  describe("wishlist", () => {
    it("saves, prices and removes items; saving twice is a no-op", async () => {
      const u = await newUser();
      const a = await u.post("/me/wishlist", { sku: BLK }).expect(201);
      expect(a.body).toMatchObject({
        sku: BLK,
        slug: "shield-boxer-brief",
        name: "Shielded Boxer Brief",
        colorName: "Black",
        size: "M",
        stock: "in_stock",
        notifyOnRestock: false,
        price: { mrp: 149_900, price: 89_900, youSave: 60_000, badge: "40% OFF" },
      });
      const again = await u.post("/me/wishlist", { sku: BLK }).expect(201);
      expect(again.body.id).toBe(a.body.id);
      await u.post("/me/wishlist", { sku: "SBB-5-RED-M" }).expect(400);

      const out = await u.post("/me/wishlist", { sku: OUT }).expect(201);
      expect(out.body.stock).toBe("out_of_stock");
      const notify = await u.post(`/me/wishlist/${out.body.id}/notify`, {}).expect(200);
      expect(notify.body.notifyOnRestock).toBe(true);
      await u.post(`/me/wishlist/${out.body.id}/notify`, { enabled: false }).expect(200);

      expect((await u.get("/me/wishlist")).body.items.map((i: { sku: string }) => i.sku)).toEqual([OUT, BLK]);
      await u.delete(`/me/wishlist/${a.body.id}`).expect(204);
      await u.delete(`/me/wishlist/${a.body.id}`).expect(404);
      const stranger = await newUser();
      await stranger.delete(`/me/wishlist/${out.body.id}`).expect(404);
      await stranger.post(`/me/wishlist/${out.body.id}/notify`, {}).expect(404);
    });

    it("moves a cart item to the wishlist and back with add-all-to-cart (skipping out-of-stock)", async () => {
      const u = await newUser();
      const pack = await u.post("/cart/items", { purchaseType: "pack3", picks: [BLK, GRA, NVY] }).expect(201);
      const moved = await u.post(`/cart/items/${pack.body.items[0].id}/move-to-wishlist`).expect(200);
      expect(moved.body.items).toHaveLength(0);
      await u.post("/me/wishlist", { sku: OUT }).expect(201);
      const list = (await u.get("/me/wishlist")).body.items;
      expect(list.map((i: { sku: string }) => i.sku).sort()).toEqual([BLK, GRA, NVY, OUT].sort());

      const res = await u.post("/me/wishlist/add-all-to-cart").expect(200);
      expect(res.body.added).toHaveLength(3);
      expect(res.body.skipped).toEqual([
        { id: list.find((i: { sku: string }) => i.sku === OUT).id, reason: "out_of_stock" },
      ]);
      expect(res.body.cartCount).toBe(3);
      const cart = (await u.get("/cart")).body;
      expect(
        cart.items.map((i: { purchaseType: string; picks: string[] }) => [i.purchaseType, i.picks[0]]).sort(),
      ).toEqual(
        [
          ["single", BLK],
          ["single", GRA],
          ["single", NVY],
        ].sort(),
      );
    });

    it("shares a read-only link", async () => {
      const u = await signedInClient(t, `share${++n}@example.com`, { firstName: "Marcus", lastName: "Kade" });
      await u.post("/me/wishlist", { sku: NVY }).expect(201);
      const share = await u.post("/me/wishlist/share").expect(200);
      expect(share.body.path).toBe(`/wishlists/shared/${share.body.token}`);
      expect((await u.post("/me/wishlist/share")).body.token).toBe(share.body.token);

      const pub = await client(t).get(`/wishlists/shared/${share.body.token}`).expect(200);
      expect(pub.body.ownerName).toBe("Marcus K.");
      expect(pub.body.items).toEqual([
        expect.objectContaining({ sku: NVY, name: "Shielded Boxer Brief", price: expect.any(Object) }),
      ]);
      expect(pub.body.items[0]).not.toHaveProperty("id");
      await client(t).get("/wishlists/shared/nope").expect(404);
    });
  });
});
