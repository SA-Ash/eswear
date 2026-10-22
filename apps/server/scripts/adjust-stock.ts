/**
 * Changes stock until an admin portal exists. Every change is a
 * stock_movements row; back-in-stock and page refreshes follow automatically
 * (outbox → worker).
 *
 *   pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M --add 50            # new stock arrived
 *   pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M --remove 2 --note "damaged"
 *   pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M --eta 2026-11-06    # "back Nov 6" while sold out
 *   pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M --eta none         # clear it
 *   pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M                     # show current numbers
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { getModelToken } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { MongoTx } from "../src/infra/mongo/mongo-tx.service";
import { CatalogCache } from "../src/modules/catalog/catalog-cache.service";
import { InventoryItem } from "../src/modules/catalog/inventory.schema";
import { InventoryService } from "../src/modules/catalog/inventory.service";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  loadDotenv();
  const sku = arg("sku");
  if (!sku) throw new Error("Pass --sku, e.g. --sku SBB-5-BLK-M");
  const add = Number(arg("add") ?? 0);
  const remove = Number(arg("remove") ?? 0);
  const note = arg("note") ?? "cli";
  const eta = arg("eta");
  if (eta && eta !== "none" && !/^\d{4}-\d{2}-\d{2}$/.test(eta))
    throw new Error("--eta takes YYYY-MM-DD or none");

  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const inventory = app.get(InventoryService);
    const tx = app.get(MongoTx);
    if (add) await tx.run((s) => inventory.restock(s, sku, add, "restock", note));
    if (remove) await tx.run((s) => inventory.adjust(s, sku, -remove, note));
    if (eta) {
      // Noon IST, so the IST calendar date is the one given.
      await inventory.setRestockEta(sku, eta === "none" ? null : new Date(`${eta}T12:00:00+05:30`));
      await app.get(CatalogCache).invalidate();
    }
    const row = await app
      .get<Model<InventoryItem>>(getModelToken(InventoryItem.name))
      .findOne({ sku })
      .lean();
    if (!row) throw new Error(`Unknown SKU ${sku}`);
    console.warn(
      `${sku}: onHand ${row.onHand}, reserved ${row.reserved}, available ${row.available}${row.restockEta ? `, back ${row.restockEta.toISOString().slice(0, 10)}` : ""}`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
