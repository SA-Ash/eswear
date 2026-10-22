/**
 * Catalog cache hit rate (Redis counters kept by CatalogCache since the last reset).
 *
 *   pnpm --filter @eswear/server cache:stats            # print
 *   pnpm --filter @eswear/server cache:stats -- --reset # print, then zero the counters
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { CatalogCache } from "../src/modules/catalog/catalog-cache.service";

async function main() {
  loadDotenv();
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const s = await app.get(CatalogCache).stats(process.argv.includes("--reset"));
    const rate = s.hitRate === null ? "n/a" : `${(s.hitRate * 100).toFixed(1)}%`;
    console.warn(`Catalog cache: ${s.hits} hits, ${s.misses} misses, hit rate ${rate}`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
