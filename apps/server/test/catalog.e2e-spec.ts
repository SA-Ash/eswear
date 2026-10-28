import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { MongoTx } from "../src/infra/mongo/mongo-tx.service";
import { OutboxEventDoc } from "../src/infra/outbox/outbox-event.schema";
import { QueueName } from "../src/infra/queue/queue-names";
import { QueueService } from "../src/infra/queue/queue.service";
import { CatalogJobs } from "../src/modules/catalog/catalog.jobs";
import { CatalogService } from "../src/modules/catalog/catalog.service";
import { WASH_BAG_SKU } from "../src/modules/catalog/catalog.seed";
import { InventoryItem, StockMovement, StockReservation } from "../src/modules/catalog/inventory.schema";
import { InventoryService } from "../src/modules/catalog/inventory.service";
import { SaleEvent } from "../src/modules/catalog/sale-event.schema";
import { SaleService } from "../src/modules/catalog/sale.service";
import { Product } from "../src/modules/catalog/product.schema";
import { model, seed, setStock } from "./support/catalog";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";

const BLK_M = briefSku(5, "black", "M");

describe("T08 catalog & inventory", () => {
  let t: TestApp;
  let worker: TestingModule;
  let hook: Server;
  const received: { secret?: string; paths: string[] }[] = [];

  const inventory = () => t.moduleRef.get(InventoryService);
  const tx = () => t.moduleRef.get(MongoTx);
  const stock = (sku: string) =>
    model<InventoryItem>(t.moduleRef, InventoryItem.name).findOne({ sku }).lean();
  const events = (type: string) =>
    model<OutboxEventDoc>(t.moduleRef, OutboxEventDoc.name).find({ type }).lean();
  const http = () => t.http();

  beforeAll(async () => {
    // Stands in for the Next.js /api/revalidate route.
    hook = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        received.push({
          secret: req.headers["x-revalidate-secret"] as string,
          paths: JSON.parse(body).paths,
        });
        res.end("{}");
      });
    }).listen(0);
    const port = (hook.address() as AddressInfo).port;
    await useTestEnv({
      NEXT_REVALIDATE_URL: `http://127.0.0.1:${port}/api/revalidate`,
      NEXT_REVALIDATE_SECRET: "test-revalidate-secret-123",
    });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
    hook.close();
  });

  describe("public product API", () => {
    it("lists the storefront products by popularity with the active sale", async () => {
      const { body } = await http().get("/v1/products").expect(200);
      expect(body.items.map((p: { slug: string }) => p.slug)).toEqual([
        "shield-trunk",
        "shield-boxer-brief",
        "shield-long-brief",
        "wash-bag",
      ]);
      const boxer = body.items[1];
      expect(boxer).toMatchObject({
        name: "Shielded Boxer Brief",
        kind: "brief",
        inseam: 5,
        mrpPaise: 149900,
        sizes: ["XS", "S", "M", "L", "XL", "XXL"],
        sale: { name: "Launch sale", percentOff: 40 },
        inStock: true,
      });
      expect(boxer.colors.map((c: { id: string }) => c.id)).toEqual(["black", "graphite", "navy", "sand"]);
      expect(boxer.images[0]).toEqual({
        url: "/products/black.jpg",
        alt: expect.any(String),
        color: "black",
      });
      expect(new Date(boxer.sale.endsAt).getTime()).toBeGreaterThan(Date.now());
      expect(body.items[3]).toMatchObject({ slug: "wash-bag", sale: null, mrpPaise: 19900 });
    });

    it("filters and sorts", async () => {
      const slugs = async (qs: string) =>
        (await http().get(`/v1/products?${qs}`).expect(200)).body.items.map((p: { slug: string }) => p.slug);
      expect(await slugs("inseam=7")).toEqual(["shield-long-brief"]);
      expect(await slugs("color=sand")).toEqual(["shield-trunk", "shield-boxer-brief", "shield-long-brief"]);
      expect(await slugs("pack=refill")).toHaveLength(3);
      expect(await slugs("kind=accessory")).toEqual(["wash-bag"]);
      expect((await slugs("sort=price_asc"))[0]).toBe("wash-bag");
      expect((await slugs("sort=price_desc"))[3]).toBe("wash-bag");
      await http().get("/v1/products?inseam=4").expect(400);
      await http().get("/v1/products?color=red").expect(400);
    });

    it("shows variants with stock states matching the product page", async () => {
      const { body } = await http().get("/v1/products/shield-boxer-brief").expect(200);
      expect(body.variants).toHaveLength(24);
      const v = (color: string, size: string) =>
        body.variants.find((x: { color: string; size: string }) => x.color === color && x.size === size);
      expect(v("black", "XXL")).toMatchObject({ sku: "SBB-5-BLK-XXL", stock: "out_of_stock", left: null });
      expect(v("sand", "XXL").stock).toBe("out_of_stock");
      expect(v("black", "M")).toMatchObject({ stock: "in_stock", left: null });
      expect(body.accordions.map((a: { title: string }) => a.title)).toContain("Fabric & care");

      const long = await http().get("/v1/products/shield-long-brief").expect(200);
      expect(long.body.variants.find((x: { sku: string }) => x.sku === "SLB-7-BLK-L")).toMatchObject({
        stock: "low",
        left: 9,
      });

      const missing = await http().get("/v1/products/nope").expect(404);
      expect(missing.body.code).toBe("PRODUCT_NOT_FOUND");
    });

    it("getVariants returns product, variant and MRP for pricing", async () => {
      const map = await t.moduleRef.get(CatalogService).getVariants([BLK_M, WASH_BAG_SKU, "SBB-5-RED-M"]);
      expect(map.size).toBe(2);
      expect(map.get(BLK_M)).toMatchObject({
        slug: "shield-boxer-brief",
        name: "Shielded Boxer Brief",
        mrpPaise: 149900,
        hsn: "6107",
        color: "black",
        colorName: "Black",
        size: "M",
        inseam: 5,
        active: true,
        sellsInPacks: true,
      });
      expect(map.get(WASH_BAG_SKU)).toMatchObject({
        kind: "accessory",
        mrpPaise: 19900,
        sellsInPacks: false,
      });
    });
  });

  describe("stock operations", () => {
    it("only one of many concurrent checkouts gets the last unit", async () => {
      const sku = briefSku(3, "navy", "S");
      await setStock(t.moduleRef, sku, 1);
      const attempts = await Promise.allSettled(
        Array.from({ length: 6 }, (_, i) =>
          tx().run((s) => inventory().reserve(s, `race-${i}`, [{ sku, qty: 1 }])),
        ),
      );
      const ok = attempts.filter((a) => a.status === "fulfilled");
      const failed = attempts.filter((a) => a.status === "rejected") as PromiseRejectedResult[];
      expect(ok).toHaveLength(1);
      expect(failed.every((f) => (f.reason as { code?: string }).code === "OUT_OF_STOCK")).toBe(true);
      expect(await stock(sku)).toMatchObject({ onHand: 1, reserved: 1, available: 0 });
      expect(await model(t.moduleRef, StockReservation.name).countDocuments({ orderId: /^race-/ })).toBe(1);
    });

    it("is all-or-nothing across lines", async () => {
      const a = briefSku(3, "graphite", "S");
      const b = briefSku(3, "graphite", "M");
      await setStock(t.moduleRef, a, 5);
      await setStock(t.moduleRef, b, 1);
      const err = await tx()
        .run((s) =>
          inventory().reserve(s, "aon-1", [
            { sku: a, qty: 2 },
            { sku: b, qty: 2 },
          ]),
        )
        .catch((e) => e);
      expect(err).toMatchObject({ code: "OUT_OF_STOCK", fields: { [b]: "Only 1 left" } });
      expect(await stock(a)).toMatchObject({ available: 5, reserved: 0 });
      expect(await model(t.moduleRef, StockReservation.name).exists({ orderId: "aon-1" })).toBeNull();
    });

    it("commit and release do the right math, idempotently", async () => {
      const sku = briefSku(3, "black", "XL");
      await setStock(t.moduleRef, sku, 10);
      await tx().run((s) =>
        inventory().reserve(s, "order-c", [
          { sku, qty: 2 },
          { sku, qty: 1 },
        ]),
      );
      expect(await stock(sku)).toMatchObject({ onHand: 10, reserved: 3, available: 7 });
      await tx().run((s) => inventory().reserve(s, "order-c", [{ sku, qty: 3 }])); // same order again: no double hold
      expect(await stock(sku)).toMatchObject({ reserved: 3, available: 7 });

      await tx().run((s) => inventory().commit(s, "order-c"));
      await tx().run((s) => inventory().commit(s, "order-c"));
      expect(await stock(sku)).toMatchObject({ onHand: 7, reserved: 0, available: 7 });
      await expect(tx().run((s) => inventory().release(s, "order-c"))).rejects.toMatchObject({
        code: "CONFLICT",
      });

      await tx().run((s) => inventory().reserve(s, "order-r", [{ sku, qty: 4 }]));
      expect(await tx().run((s) => inventory().release(s, "order-r"))).toBe(true);
      expect(await tx().run((s) => inventory().release(s, "order-r"))).toBe(false);
      expect(await stock(sku)).toMatchObject({ onHand: 7, reserved: 0, available: 7 });
      await expect(tx().run((s) => inventory().commit(s, "order-r"))).rejects.toMatchObject({
        code: "RESERVATION_RELEASED",
      });

      const moves = await model<StockMovement>(t.moduleRef, StockMovement.name)
        .find({ sku })
        .sort({ at: 1 })
        .lean();
      expect(moves.map((m) => `${m.reason}:${m.delta}`)).toEqual([
        "reserve:-3",
        "sale:-3",
        "reserve:-4",
        "release:4",
      ]);
    });

    it("releases expired holds and tells orders", async () => {
      const sku = briefSku(3, "black", "L");
      await setStock(t.moduleRef, sku, 3);
      await tx().run((s) => inventory().reserve(s, "order-x", [{ sku, qty: 2 }], 15));
      await model(t.moduleRef, StockReservation.name).updateOne(
        { orderId: "order-x" },
        { $set: { expiresAt: new Date(Date.now() - 1000) } },
      );
      expect(await inventory().releaseExpired()).toBe(1);
      expect(await stock(sku)).toMatchObject({ available: 3, reserved: 0 });
      expect((await events("StockReservationExpired")).map((e) => e.payload)).toContainEqual({
        orderId: "order-x",
      });
    });

    it("emits VariantRestocked and StockStateChanged when stock comes back", async () => {
      const sku = briefSku(5, "black", "XXL"); // seeded at 0
      await tx().run((s) => inventory().restock(s, sku, 30, "restock", "PO-1"));
      expect(await stock(sku)).toMatchObject({ onHand: 30, available: 30 });
      expect((await events("VariantRestocked")).map((e) => e.payload)).toContainEqual(
        expect.objectContaining({ sku, available: 30 }),
      );
      expect((await events("StockStateChanged")).map((e) => e.payload)).toContainEqual(
        expect.objectContaining({ sku, from: "out_of_stock", to: "in_stock" }),
      );
      await expect(tx().run((s) => inventory().adjust(s, sku, -31, "count"))).rejects.toMatchObject({
        code: "CONFLICT",
      });
      await tx().run((s) => inventory().adjust(s, sku, -25, "count"));
      expect(await stock(sku)).toMatchObject({ onHand: 5, available: 5 });
    });

    it("refreshes the cached product page when a stock state changes", async () => {
      const sku = briefSku(5, "navy", "L");
      const state = async () =>
        (await http().get("/v1/products/shield-boxer-brief").expect(200)).body.variants.find(
          (v: { sku: string }) => v.sku === sku,
        ).stock;
      expect(await state()).toBe("in_stock"); // now cached
      await tx().run((s) => inventory().adjust(s, sku, -95, "count")); // 100 → 5 (low)
      await waitFor(async () => (await state()) === "low");
      await waitFor(() => received.some((r) => r.paths.includes("/products/shield-boxer-brief")));
      expect(received[0]!.secret).toBe("test-revalidate-secret-123");
    });
  });

  describe("sales", () => {
    it("applies sales in [startsAt, endsAt), biggest discount winning", async () => {
      const sales = t.moduleRef.get(SaleService);
      const product = await model<Product>(t.moduleRef, Product.name).findOne({ slug: "wash-bag" }).lean();
      const t0 = new Date("2027-01-10T00:00:00Z");
      const t1 = new Date("2027-01-20T00:00:00Z");
      await model(t.moduleRef, SaleEvent.name).create([
        { name: "Bag week", percentOff: 20, productIds: [product!._id], startsAt: t0, endsAt: t1 },
        {
          name: "Sitewide",
          percentOff: 10,
          productIds: [],
          startsAt: t0,
          endsAt: new Date("2027-01-25T00:00:00Z"),
        },
      ]);
      const at = async (d: Date) => (await sales.activeSaleFor(product!._id, d))?.name ?? null;
      expect(await at(new Date(t0.getTime() - 1))).toBeNull();
      expect(await at(t0)).toBe("Bag week");
      expect(await at(new Date(t1.getTime() - 1))).toBe("Bag week");
      expect(await at(t1)).toBe("Sitewide");
      expect(await at(new Date("2027-01-25T00:00:00Z"))).toBeNull();
    });

    it("the sales.expire cron switches ended sales off and refreshes pages", async () => {
      const ended = await model<SaleEvent>(t.moduleRef, SaleEvent.name).create({
        name: "Flash",
        percentOff: 50,
        productIds: [],
        startsAt: new Date(Date.now() - 3600_000),
        endsAt: new Date(Date.now() - 1000),
        startHandledAt: new Date(),
      });
      await worker.get(CatalogJobs).saleTransitions();
      expect(await model<SaleEvent>(t.moduleRef, SaleEvent.name).findById(ended._id).lean()).toMatchObject({
        active: false,
      });
      const jobs = await worker
        .get(QueueService)
        .queue(QueueName.NextRevalidate)
        .getJobs(["waiting", "active", "completed", "delayed"]);
      expect(jobs.some((j) => (j.data as { paths: string[] }).paths.includes("/shop"))).toBe(true);
    });
  });
});
