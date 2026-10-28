import type { TestingModule } from "@nestjs/testing";
import { Types } from "mongoose";
import { briefSku } from "@eswear/shared";
import { MongoTx } from "../src/infra/mongo/mongo-tx.service";
import { WASH_BAG_SKU } from "../src/modules/catalog/catalog.seed";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { Coupon, CouponGrant } from "../src/modules/pricing/coupon.schema";
import { CouponsService } from "../src/modules/pricing/coupons.service";
import { ORDER_HISTORY } from "../src/modules/pricing/order-history";
import { PricingService, type QuoteInput } from "../src/modules/pricing/pricing.service";
import { StoreCreditService } from "../src/modules/pricing/store-credit.service";
import { UsersService } from "../src/modules/users/users.service";
import { model, seed } from "./support/catalog";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { signedInClient } from "./support/users";

const BLK = briefSku(5, "black", "M");
const GRA = briefSku(5, "graphite", "M");
const NVY = briefSku(5, "navy", "M");
const rupees = (p: number) => p / 100;

/** The cart on the screens: Refill 3-pack box (Black, Graphite, Navy · M) + wash bag. */
const CART_D: QuoteInput["lines"] = [
  { id: "box", purchaseType: "refill", picks: [BLK, GRA, NVY], qty: 1 },
  { id: "bag", purchaseType: "single", picks: [WASH_BAG_SKU], qty: 1 },
];

describe("T09 pricing, coupons, store credit", () => {
  let t: TestApp;
  let worker: TestingModule;
  const orders = { count: 0, placedOrderCount: async () => orders.count };
  const pricing = () => t.moduleRef.get(PricingService);
  const coupons = () => t.moduleRef.get(CouponsService);
  const tx = () => t.moduleRef.get(MongoTx);
  let n = 0;
  const newUser = () => signedInClient(t, `buyer${++n}@example.com`);
  /** A user created directly (no sign-up event, so no WELCOME10). */
  const plainUser = async () =>
    (await t.moduleRef.get(UsersService).create({ email: `plain${++n}@example.com` }))._id.toString();

  beforeAll(async () => {
    await useTestEnv({ EMAIL_PROVIDER: "memory", SMS_PROVIDER: "memory", WHATSAPP_PROVIDER: "memory" });
    t = await createTestApp({ overrides: [{ provide: ORDER_HISTORY, useValue: orders }] });
    worker = await createTestWorker();
    await seed(t.moduleRef);
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });
  beforeEach(() => {
    MemoryInbox.reset();
    orders.count = 0;
  });

  describe("product page price box", () => {
    it("prices every way to buy a brief", async () => {
      const { body } = await t.http().get(`/v1/pricing/preview?sku=${BLK}`).expect(200);
      expect(body.sale).toMatchObject({ percentOff: 40 });
      expect(
        body.options.map(
          (o: { purchaseType: string; pairs: number; price: number; mrp: number; badge: string }) => [
            o.purchaseType,
            o.pairs,
            rupees(o.mrp),
            rupees(o.price),
            o.badge,
          ],
        ),
      ).toEqual([
        ["single", 1, 1499, 899, "40% OFF"],
        ["pack3", 3, 4497, 2427, "40% OFF + 10% 3-PACK"],
        ["refill", 1, 1499, 764, "40% OFF + 15% REFILL"],
        ["refill", 3, 4497, 2292, "40% OFF + 15% REFILL"],
      ]);
      expect(body.options[3]).toMatchObject({ pricePerPair: 76_400, youSavePercent: 49 });
    });

    it("accessories: one-time only, no sale", async () => {
      const { body } = await t.http().get(`/v1/pricing/preview?sku=${WASH_BAG_SKU}`).expect(200);
      expect(body).toMatchObject({
        sale: null,
        options: [{ purchaseType: "single", price: 19_900, badge: null }],
      });
      await t.http().get("/v1/pricing/preview?sku=SBB-5-RED-M").expect(400);
      await t.http().get("/v1/pricing/preview?sku=nope").expect(400);
    });
  });

  describe("quote against the seeded catalog", () => {
    it("matches the screens: ₹4,696 → ₹2,491, and ₹2,242 with SHIELD10", async () => {
      const q = await pricing().quote({ lines: CART_D });
      expect([q.totals.mrp, q.totals.saleOff, q.totals.refillOff, q.totals.total].map(rupees)).toEqual([
        4696, 1800, 405, 2491,
      ]);
      expect(q.lines.map((l) => [l.id, l.title, l.detail])).toEqual([
        ["box", "Shielded Boxer Brief · 3-pack", 'Black, Graphite, Navy · 5" · M'],
        ["bag", "Wash bag", ""],
      ]);
      const withCoupon = await pricing().quote({ lines: CART_D, couponCode: "shield10" });
      expect(withCoupon.coupon).toEqual({ code: "SHIELD10", label: "10% off", discount: 24_900 });
      expect(rupees(withCoupon.totals.total)).toBe(2242);
    });

    it("rejects COD with a Refill item (example G) and invalid lines", async () => {
      await expect(pricing().quote({ lines: CART_D, paymentMethod: "cod" })).rejects.toMatchObject({
        code: "COD_NOT_ALLOWED",
      });
      await expect(
        pricing().quote({ lines: [{ purchaseType: "pack3", picks: [BLK], qty: 1 }] }),
      ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
      await expect(
        pricing().quote({ lines: [{ purchaseType: "refill", picks: [WASH_BAG_SKU], qty: 1 }] }),
      ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
      await expect(
        pricing().quote({
          lines: [{ purchaseType: "pack3", picks: [BLK, GRA, briefSku(3, "navy", "M")], qty: 1 }],
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
      });
      await expect(
        pricing().quote({ lines: [{ purchaseType: "single", picks: ["SBB-5-RED-M"], qty: 1 }] }),
      ).rejects.toMatchObject({ code: "VARIANT_UNAVAILABLE" });
    });

    it("reports a bad coupon in the cart but rejects it at checkout", async () => {
      const q = await pricing().quote({ lines: CART_D, couponCode: "NOPE" });
      expect(q.coupon).toBeNull();
      expect(q.couponError).toEqual({ code: "COUPON_INVALID", message: "NOPE isn't a valid code" });
      expect(rupees(q.totals.total)).toBe(2491);
      await expect(
        pricing().quote({ lines: CART_D, couponCode: "NOPE", strictCoupon: true }),
      ).rejects.toMatchObject({ code: "COUPON_INVALID" });
    });
  });

  describe("POST /pricing/quote (guest carts)", () => {
    it("prices lines without a session and reports a bad coupon without failing", async () => {
      const { body } = await t
        .http()
        .post("/v1/pricing/quote")
        .send({ lines: CART_D, couponCode: "shield10" })
        .expect(200);
      expect(rupees(body.totals.total)).toBe(2242);
      expect(body.lines.map((l: { id: string }) => l.id)).toEqual(["box", "bag"]);
      const bad = await t
        .http()
        .post("/v1/pricing/quote")
        .send({ lines: CART_D, couponCode: "NOPE" })
        .expect(200);
      expect(bad.body.couponError.code).toBe("COUPON_INVALID");
      const welcome = await t
        .http()
        .post("/v1/pricing/quote")
        .send({ lines: CART_D, couponCode: "WELCOME10" })
        .expect(200);
      expect(welcome.body.couponError.message).toBe("Log in to use WELCOME10");
      await t
        .http()
        .post("/v1/pricing/quote")
        .send({ lines: [{ purchaseType: "single", picks: ["nope"], qty: 1 }] })
        .expect(400);
    });

    it("uses the signed-in user's coupons and store credit", async () => {
      const c = await newUser();
      await waitFor(
        async () =>
          !!(await model(t.moduleRef, CouponGrant.name).exists({ userId: new Types.ObjectId(c.userId) })),
      );
      const { body } = await c
        .post("/pricing/quote", {
          lines: [{ purchaseType: "single", picks: [BLK], qty: 1 }],
          couponCode: "WELCOME10",
        })
        .expect(200);
      expect(body.coupon).toMatchObject({ code: "WELCOME10", discount: 9_000 });
    });
  });

  describe("WELCOME10", () => {
    it("is granted at sign-up and usable once, on the first order only", async () => {
      const c = await newUser();
      await waitFor(
        async () =>
          !!(await model(t.moduleRef, CouponGrant.name).exists({ userId: new Types.ObjectId(c.userId) })),
      );
      const q = await pricing().quote({
        userId: c.userId,
        lines: [{ purchaseType: "single", picks: [BLK], qty: 1 }],
        couponCode: "WELCOME10",
      });
      expect(q.coupon).toMatchObject({
        code: "WELCOME10",
        label: "10% off your first order",
        discount: 9_000,
      });

      orders.count = 1;
      const later = await pricing().quote({
        userId: c.userId,
        lines: [{ purchaseType: "single", picks: [BLK], qty: 1 }],
        couponCode: "WELCOME10",
      });
      expect(later.couponError?.message).toBe("WELCOME10 is for your first order only");
      orders.count = 0;

      await tx().run((s) =>
        coupons().redeem(s, {
          code: "WELCOME10",
          userId: c.userId,
          orderId: "o-welcome",
          discountPaise: 9_000,
        }),
      );
      await tx().run((s) =>
        coupons().redeem(s, {
          code: "WELCOME10",
          userId: c.userId,
          orderId: "o-welcome",
          discountPaise: 9_000,
        }),
      ); // same order: no-op
      const again = await pricing().quote({
        userId: c.userId,
        lines: [{ purchaseType: "single", picks: [BLK], qty: 1 }],
        couponCode: "WELCOME10",
      });
      expect(again.couponError?.message).toBe("You've already used WELCOME10");
      await expect(
        tx().run((s) =>
          coupons().redeem(s, { code: "WELCOME10", userId: c.userId, orderId: "o-2", discountPaise: 9_000 }),
        ),
      ).rejects.toMatchObject({
        code: "COUPON_NOT_APPLICABLE",
      });
    });

    it("isn't available without the grant or without logging in", async () => {
      const userId = await plainUser();
      const lines = [{ purchaseType: "single" as const, picks: [BLK], qty: 1 }];
      expect((await pricing().quote({ userId, lines, couponCode: "WELCOME10" })).couponError?.message).toBe(
        "WELCOME10 isn't available on your account",
      );
      expect((await pricing().quote({ lines, couponCode: "WELCOME10" })).couponError?.message).toBe(
        "Log in to use WELCOME10",
      );
    });
  });

  describe("coupon rules", () => {
    const lines = [{ purchaseType: "single" as const, picks: [BLK], qty: 1 }]; // ₹899
    const make = (c: Partial<Coupon>) =>
      model<Coupon>(t.moduleRef, Coupon.name).create({
        type: "percent",
        value: 10,
        firstOrderOnly: false,
        perUserLimit: 0,
        excludesRefill: false,
        requiresGrant: false,
        active: true,
        ...c,
      });

    it("minimum order, maximum discount, flat amounts", async () => {
      await make({ code: "MIN1000", minOrderPaise: 100_000 });
      expect((await pricing().quote({ lines, couponCode: "MIN1000" })).couponError?.message).toBe(
        "Add ₹101 more to use MIN1000",
      );
      await make({ code: "CAP50", value: 50, maxDiscountPaise: 20_000 });
      expect((await pricing().quote({ lines, couponCode: "CAP50" })).totals.couponOff).toBe(20_000);
      await make({ code: "FLAT150", type: "flat", value: 15_000 });
      expect(
        rupees((await pricing().quote({ lines, couponCode: "FLAT150" })).totals.itemsTotal - 15_000),
      ).toBe(749);
    });

    it("date window, global limit, Refill exclusion", async () => {
      await make({ code: "LATER", startsAt: new Date(Date.now() + 3600_000) });
      await make({ code: "OVER", endsAt: new Date(Date.now() - 1000) });
      expect((await pricing().quote({ lines, couponCode: "LATER" })).couponError?.code).toBe(
        "COUPON_INVALID",
      );
      expect((await pricing().quote({ lines, couponCode: "OVER" })).couponError?.code).toBe("COUPON_INVALID");

      await make({ code: "ONCE", usageLimit: 1 });
      const a = await plainUser();
      const b = await plainUser();
      await tx().run((s) =>
        coupons().redeem(s, { code: "ONCE", userId: a, orderId: "o-a", discountPaise: 9_000 }),
      );
      await expect(
        tx().run((s) =>
          coupons().redeem(s, { code: "ONCE", userId: b, orderId: "o-b", discountPaise: 9_000 }),
        ),
      ).rejects.toMatchObject({
        code: "COUPON_NOT_APPLICABLE",
      });
      expect((await pricing().quote({ lines, couponCode: "ONCE" })).couponError?.message).toBe(
        "ONCE has been fully used",
      );

      await make({ code: "NOREFILL", excludesRefill: true });
      const refillOnly = await pricing().quote({ lines: [CART_D[0]!], couponCode: "NOREFILL" });
      expect(refillOnly.couponError?.message).toBe("NOREFILL doesn't apply to Refill Plan items");
      const mixed = await pricing().quote({ lines: CART_D, couponCode: "NOREFILL" });
      expect(mixed.lines.map((l) => l.couponOff)).toEqual([0, 2_000]);
    });
  });

  describe("store credit", () => {
    it("credits, shows the balance, applies to a quote and debits once per order", async () => {
      const c = await newUser();
      const credit = t.moduleRef.get(StoreCreditService);
      await tx().run((s) => credit.credit(s, c.userId, 50_000, "goodwill", { note: "late delivery" }));
      const { body } = await c.get("/me/store-credit").expect(200);
      expect(body).toMatchObject({
        balance: 50_000,
        formatted: "₹500",
        entries: [{ delta: 50_000, reason: "goodwill", note: "late delivery" }],
      });
      expect((await c.get("/me")).body.storeCreditPaise).toBe(50_000);

      const q = await pricing().quote({
        userId: c.userId,
        lines: [{ purchaseType: "single", picks: [BLK], qty: 1 }],
        useStoreCredit: true,
      });
      expect([q.totals.storeCredit, q.totals.total].map(rupees)).toEqual([500, 478]);

      await tx().run((s) => credit.debit(s, c.userId, 50_000, "o-sc"));
      await tx().run((s) => credit.debit(s, c.userId, 50_000, "o-sc")); // retried webhook: no double spend
      expect(await credit.balance(c.userId)).toBe(0);
      await expect(tx().run((s) => credit.debit(s, c.userId, 100, "o-sc2"))).rejects.toMatchObject({
        code: "INSUFFICIENT_STORE_CREDIT",
      });
      await t.http().get("/v1/me/store-credit").expect(401);
    });
  });
});
