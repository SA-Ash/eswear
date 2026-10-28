import { getModelToken } from "@nestjs/mongoose";
import { FULL_RANGE } from "@eswear/shared";
import type { INestApplicationContext } from "@nestjs/common";
import type { Model } from "mongoose";
import { CatalogCache } from "../../src/modules/catalog/catalog-cache.service";
import { DEMO_STOCK_STATES, seedCatalog } from "../../src/modules/catalog/catalog.seed";
import { InventoryItem } from "../../src/modules/catalog/inventory.schema";
import { Product } from "../../src/modules/catalog/product.schema";
import { SaleEvent } from "../../src/modules/catalog/sale-event.schema";
import { Coupon } from "../../src/modules/pricing/coupon.schema";
import { seedCoupons } from "../../src/modules/pricing/coupons.service";

export const model = <T>(app: INestApplicationContext, name: string) =>
  app.get<Model<T>>(getModelToken(name));

/** Seeds the storefront catalog (products, stock, 40% launch sale on briefs) and the coupons. */
export async function seed(app: INestApplicationContext) {
  const result = await seedCatalog({
    products: model<Product>(app, Product.name),
    inventory: model<InventoryItem>(app, InventoryItem.name),
    sales: model<SaleEvent>(app, SaleEvent.name),
    cache: app.get(CatalogCache),
    // Tests cover the whole range, not just what's on sale now.
    range: FULL_RANGE,
    // Test amounts (₹899 sale price, 3-pack ₹2,427…) are written against this fixture MRP.
    briefMrpPaise: 149_900,
    launchSale: { percentOff: 40 },
    stockOverrides: DEMO_STOCK_STATES,
  });
  await seedCoupons(model<Coupon>(app, Coupon.name));
  return result;
}

/** Sets a SKU's stock directly (test setup only; real code goes through InventoryService). */
export async function setStock(app: INestApplicationContext, sku: string, available: number) {
  await model<InventoryItem>(app, InventoryItem.name).updateOne(
    { sku },
    { $set: { onHand: available, available, reserved: 0, committedRefill: 0 } },
  );
  await app.get(CatalogCache).invalidate();
}
