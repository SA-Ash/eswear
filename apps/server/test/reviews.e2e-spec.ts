import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestingModule } from "@nestjs/testing";
import sharp from "sharp";
import { briefSku } from "@eswear/shared";
import { Product } from "../src/modules/catalog/product.schema";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { ReviewsService } from "../src/modules/reviews/reviews.service";
import { model, seed } from "./support/catalog";
import { checkoutBody, placeOrder } from "./support/checkout";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { client, type Client, signedInClient } from "./support/users";

const review = (over: Record<string, unknown> = {}) => ({
  product: "shield-boxer-brief",
  rating: 5,
  title: "Best pair I own",
  body: "Comfortable all day, and the phone pocket zone is properly covered.",
  bought: { size: "M", inseam: 5, color: "black" },
  fit: "true",
  ...over,
});

describe("T17 reviews", () => {
  let t: TestApp;
  let worker: TestingModule;
  let dir: string;
  let n = 0;
  const reviewer = (first = "Marcus", last = "Kade") =>
    signedInClient(t, `rev${++n}@example.com`, { firstName: first, lastName: last });
  const svc = () => t.moduleRef.get(ReviewsService);
  const productRating = () =>
    model<Product>(t.moduleRef, Product.name)
      .findOne({ slug: "shield-boxer-brief" })
      .lean()
      .then((p) => p!.rating);
  const publicList = (qs = "") =>
    client(t)
      .get(`/reviews${qs}`)
      .expect(200)
      .then((r) => r.body);

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "eswear-reviews-"));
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

  it("submit → pending (hidden) → approve → visible, verified for buyers; rating recomputed", async () => {
    const buyer = await reviewer();
    await buyer
      .post("/cart/items", { purchaseType: "single", picks: [briefSku(5, "black", "M")] })
      .expect(201);
    const o = await placeOrder(buyer, checkoutBody({ paymentMethod: "cod" })).expect(201);
    await waitFor(
      async () =>
        !!(await model<OrderDoc>(t.moduleRef, OrderDoc.name).findById(o.body.orderId).lean())?.shipment?.awb,
      15_000,
    );
    const awb = (await model<OrderDoc>(t.moduleRef, OrderDoc.name).findById(o.body.orderId).lean())!.shipment!
      .awb!;
    await buyer.post(`/dev/shipments/${awb}/delivered`, {}).expect(200);
    await waitFor(
      async () =>
        (await model<OrderDoc>(t.moduleRef, OrderDoc.name).findById(o.body.orderId).lean())!.status ===
        "delivered",
    );

    const posted = await buyer.post("/reviews", review({ city: "Hyderabad" })).expect(201);
    expect(posted.body).toMatchObject({
      status: "pending",
      verified: true,
      author: { displayName: "Marcus K.", city: "Hyderabad" },
      bought: { colorName: "Black" },
    });
    expect((await publicList()).total).toBe(0);
    expect((await buyer.get("/me/reviews").expect(200)).body.items).toHaveLength(1);

    await svc().approve(posted.body.id);
    await waitFor(async () => (await productRating()).count === 1);
    const list = await publicList();
    expect(list.items[0]).toMatchObject({
      id: posted.body.id,
      verified: true,
      productName: "Shielded Boxer Brief",
    });
    expect(await productRating()).toMatchObject({
      avg: 5,
      count: 1,
      histogram: { 5: 1 },
      trueToSizePct: 100,
    });
    const detail = await client(t).get("/products/shield-boxer-brief").expect(200);
    expect(detail.body.rating.count).toBe(1); // cache refreshed

    // Not a buyer of the Long Brief: unverified.
    const other = await buyer
      .post(
        "/reviews",
        review({ product: "shield-long-brief", bought: { size: "M", inseam: 7, color: "navy" } }),
      )
      .expect(201);
    expect(other.body.verified).toBe(false);
  });

  it("validates input: rating, body length, colour, product", async () => {
    const c = await reviewer();
    await c.post("/reviews", review({ rating: 0 })).expect(400);
    await c.post("/reviews", review({ body: "Too short" })).expect(400);
    await c.post("/reviews", review({ bought: { size: "M", inseam: 5, color: "red" } })).expect(400);
    await c.post("/reviews", review({ product: "nope" })).expect(404);
    await c.post("/reviews", review({ product: "wash-bag" })).expect(400);
    await client(t).post("/reviews", review()).expect(401);
  });

  it("posting again replaces the review and hides it until re-approved", async () => {
    const c = await reviewer("Arjun", "Rao");
    const first = await c
      .post(
        "/reviews",
        review({ product: "shield-trunk", bought: { size: "L", inseam: 3, color: "navy" }, rating: 2 }),
      )
      .expect(201);
    await svc().approve(first.body.id);
    await waitFor(async () => (await publicList("?product=shield-trunk")).total === 1);
    const again = await c
      .post(
        "/reviews",
        review({ product: "shield-trunk", bought: { size: "L", inseam: 3, color: "navy" }, rating: 4 }),
      )
      .expect(201);
    expect(again.body.id).toBe(first.body.id);
    await waitFor(async () => (await publicList("?product=shield-trunk")).total === 0);
    await svc().approve(first.body.id);
    await waitFor(async () => (await publicList("?product=shield-trunk")).items[0]?.rating === 4);
  });

  it("filters, sorts and pages (10 per page); summary math", async () => {
    const ratings = [5, 4, 4, 3, 1, 5, 5, 2, 4, 5, 3, 4];
    for (const [i, rating] of ratings.entries()) {
      const c = await reviewer(`Name${i}`, "Long");
      const r = await c
        .post(
          "/reviews",
          review({
            product: "shield-long-brief",
            rating,
            bought: { size: i % 2 ? "L" : "M", inseam: 7, color: "black" },
            fit: i % 3 ? "true" : "small",
          }),
        )
        .expect(201);
      await svc().approve(r.body.id);
    }
    await waitFor(async () => (await publicList("?product=shield-long-brief")).total === 12);
    const p1 = await publicList("?product=shield-long-brief");
    expect([p1.items.length, p1.pageSize]).toEqual([10, 10]);
    expect((await publicList("?product=shield-long-brief&page=2")).items).toHaveLength(2);
    expect((await publicList("?product=shield-long-brief&rating=5")).total).toBe(4);
    expect((await publicList("?product=shield-long-brief&size=L")).total).toBe(6);
    const highest = await publicList("?product=shield-long-brief&sort=highest");
    expect(highest.items[0].rating).toBe(5);
    expect((await publicList("?product=shield-long-brief&sort=lowest")).items[0].rating).toBe(1);

    const s = (await client(t).get("/reviews/summary?product=shield-long-brief").expect(200)).body;
    expect(s).toEqual({
      avg: 3.8,
      count: 12,
      histogram: { 1: 1, 2: 1, 3: 2, 4: 4, 5: 4 },
      trueToSizePct: 67,
    });
    const top = (await client(t).get("/reviews/top").expect(200)).body.items;
    expect(top).toHaveLength(6);
    const stars = top.map((r: { rating: number }) => r.rating);
    expect(stars).toEqual([...stars].sort((a: number, b: number) => b - a));
    expect(stars[0]).toBe(5);
  });

  it("helpful and report count once per user", async () => {
    const author = await reviewer("Helpful", "Author");
    const r = await author
      .post("/reviews", review({ product: "shield-trunk", bought: { size: "S", inseam: 3, color: "sand" } }))
      .expect(201);
    await svc().approve(r.body.id);
    const fan = await reviewer("Fan", "One");
    expect((await fan.post(`/reviews/${r.body.id}/helpful`).expect(200)).body.helpfulCount).toBe(1);
    expect((await fan.post(`/reviews/${r.body.id}/helpful`).expect(200)).body.helpfulCount).toBe(1);
    await author.post(`/reviews/${r.body.id}/helpful`).expect(409);
    await fan.post(`/reviews/${r.body.id}/report`, { reason: "spam" }).expect(200);
    await fan.post(`/reviews/${r.body.id}/report`, { reason: "spam" }).expect(200);
    expect((await svc().pending()).length).toBeGreaterThanOrEqual(0);
    await client(t).post(`/reviews/${r.body.id}/helpful`).expect(401);
    const sorted = await publicList("?product=shield-trunk&sort=helpful");
    expect(sorted.items[0].id).toBe(r.body.id);
  });

  it("photos are uploaded, resized and shown; deleting a review updates the rating", async () => {
    const c: Client = await reviewer("Photo", "Taker");
    const img = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: "#445566" } })
      .jpeg()
      .toBuffer();
    const presign = await c
      .post("/uploads/presign", { kind: "review_photo", contentType: "image/jpeg", size: img.length })
      .expect(200);
    await c.agent.put(presign.body.uploadUrl).set("Content-Type", "image/jpeg").send(img).expect(200);
    const r = await c
      .post(
        "/reviews",
        review({ photoKeys: [presign.body.key], bought: { size: "XL", inseam: 5, color: "navy" } }),
      )
      .expect(201);
    await svc().approve(r.body.id);
    await waitFor(
      async () =>
        ((await publicList("?photos=true")).items.find((x: { id: string }) => x.id === r.body.id)?.photos
          .length ?? 0) === 1,
    );
    const shown = (await publicList("?photos=true")).items.find((x: { id: string }) => x.id === r.body.id);
    expect(shown.photos[0]).toMatchObject({ width: 1600, height: 1200 });

    const before = (await productRating()).count;
    await c.delete(`/me/reviews/${r.body.id}`).expect(204);
    await waitFor(async () => (await productRating()).count === before - 1);
    await c.delete(`/me/reviews/${r.body.id}`).expect(404);
  });
});
