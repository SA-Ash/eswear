/**
 * Seeds the catalog (products, starting stock, launch sale) and the coupons
 * (SHIELD10, WELCOME10), and the content (tips, FAQs, lab data). Safe to re-run: stock and coupon usage are only set
 * for new rows.
 *
 *   pnpm --filter @eswear/server seed
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { getModelToken } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { CatalogCache } from "../src/modules/catalog/catalog-cache.service";
import { seedCatalog } from "../src/modules/catalog/catalog.seed";
import { ContentService } from "../src/modules/content/content.service";
import { InventoryItem } from "../src/modules/catalog/inventory.schema";
import { Product } from "../src/modules/catalog/product.schema";
import { SaleEvent } from "../src/modules/catalog/sale-event.schema";
import { Coupon } from "../src/modules/pricing/coupon.schema";
import { seedCoupons } from "../src/modules/pricing/coupons.service";

async function main() {
  loadDotenv();
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const model = <T>(name: string) => app.get<Model<T>>(getModelToken(name));
    const catalog = await seedCatalog({
      products: model<Product>(Product.name),
      inventory: model<InventoryItem>(InventoryItem.name),
      sales: model<SaleEvent>(SaleEvent.name),
      cache: app.get(CatalogCache),
      // Products are edited in the admin portal: only add what's missing.
      keepExisting: true,
    });
    const coupons = await seedCoupons(model<Coupon>(Coupon.name));
    const content = await app.get(ContentService).seed();
    console.warn(
      `Seeded ${catalog.products} products, ${catalog.newSkus} new SKUs with stock${catalog.saleCreated ? ", the launch sale" : ""}, ${coupons} new coupon(s), ${content.tips} tips, ${content.faqs} FAQs, ${content.results} lab rows.`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
