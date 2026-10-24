import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { CatalogCache } from "../src/modules/catalog/catalog-cache.service";
import { seedCatalog } from "../src/modules/catalog/catalog.seed";
import { InventoryItem } from "../src/modules/catalog/inventory.schema";
import { Product } from "../src/modules/catalog/product.schema";
import { SaleEvent } from "../src/modules/catalog/sale-event.schema";
import { model } from "./support/catalog";
import { checkoutBody, placeOrder } from "./support/checkout";
import { createTestApp, createTestWorker, type TestApp, useTestEnv } from "./support/create-test-app";
import { client, signedInClient } from "./support/users";

const BLK = briefSku(5, "black", "M");

// The real launch catalog and rules (not the full-range test fixture):
// ₹1,299 → ₹899, free delivery, no cash on delivery, no express.
describe("Launch rules", () => {
  let t: TestApp;
  let worker: TestingModule;

  beforeAll(async () => {
    await useTestEnv({
      EMAIL_PROVIDER: "memory",
      SMS_PROVIDER: "memory",
      WHATSAPP_PROVIDER: "memory",
      FREE_DELIVERY: "true",
      COD_ENABLED: "false",
      EXPRESS_DELIVERY_ENABLED: "false",
    });
    t = await createTestApp();
    worker = await createTestWorker();
    await seedCatalog({
      products: model<Product>(t.moduleRef, Product.name),
      inventory: model<InventoryItem>(t.moduleRef, InventoryItem.name),
      sales: model<SaleEvent>(t.moduleRef, SaleEvent.name),
      cache: t.moduleRef.get(CatalogCache),
    });
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });

  it("prices a pair at ₹899 (MRP ₹1,299, badge 31% OFF) and a 3-pack at ₹2,427", async () => {
    const p = await client(t).get(`/pricing/preview?sku=${BLK}`).expect(200);
    const single = p.body.options.find((o: { purchaseType: string }) => o.purchaseType === "single");
    const pack3 = p.body.options.find((o: { purchaseType: string }) => o.purchaseType === "pack3");
    expect(single).toMatchObject({ mrp: 129_900, price: 89_900, badge: "31% OFF" });
    expect(pack3).toMatchObject({ mrp: 389_700, price: 242_700 });
  });

  it("delivery is free, express isn't offered, COD isn't available or accepted", async () => {
    const pin = await client(t).get("/shipping/serviceability?pin=560001").expect(200);
    expect(pin.body.codAvailable).toBe(false);
    expect(pin.body.options.map((o: { method: string }) => o.method)).toEqual(["standard"]);
    expect(pin.body.options[0].fee).toBe(0);

    const c = await signedInClient(t, "launch@example.com");
    await c.post("/cart/items", { purchaseType: "single", picks: [BLK] }).expect(201);
    const quote = await c.get("/cart?delivery=standard&paymentMethod=prepaid").expect(200);
    expect(quote.body.quote.totals).toMatchObject({ delivery: 0, codFee: 0, total: 89_900 });

    const cod = await placeOrder(c, checkoutBody({ paymentMethod: "cod" })).expect(400);
    expect(cod.body.code).toBe("COD_NOT_ALLOWED");
    const paid = await placeOrder(c, checkoutBody({ paymentMethod: "upi" })).expect(201);
    expect(paid.body.total).toBe(89_900);
  });
});
