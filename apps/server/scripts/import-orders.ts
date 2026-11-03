/**
 * Imports order history from a CSV (the same thing as Orders → Import in the
 * admin portal). Rows whose order number matches one of our orders are attached
 * to it; the rest go to the order archive. Re-running replaces the same source.
 *
 *   pnpm --filter @eswear/server orders:import -- --source shiprocket --file orders.csv
 *   docker compose run --rm -T api node dist/scripts/import-orders.js --source shiprocket < orders.csv
 */
import "reflect-metadata";
import { readFileSync } from "node:fs";
import { NestFactory } from "@nestjs/core";
import { getConnectionToken, getModelToken } from "@nestjs/mongoose";
import type { Connection, Model } from "mongoose";
import { parseCsv, toCsv } from "../src/common/csv/csv";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { OrderArchive, OrderArchiveSchema } from "../src/modules/admin/order-archive.schema";
import { IMPORT_MAX, OrderRecordsService } from "../src/modules/admin/order-records.service";
import { OrderDoc } from "../src/modules/orders/order.schema";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  loadDotenv();
  const source = arg("source");
  if (!source) throw new Error("Pass --source <name>, e.g. --source shiprocket");
  const file = arg("file");
  const text = readFileSync(file ?? 0, "utf8");
  const [header, ...rows] = parseCsv(text);
  if (!header || !rows.length) throw new Error("The CSV has no rows under its header");

  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const orders = app.get<Model<OrderDoc>>(getModelToken(OrderDoc.name));
    const conn = app.get<Connection>(getConnectionToken());
    const archive = (conn.models[OrderArchive.name] ??
      conn.model(OrderArchive.name, OrderArchiveSchema)) as unknown as Model<OrderArchive>;
    const records = new OrderRecordsService(orders, archive);
    const by = {
      id: "script",
      email: "script:orders-import",
      name: "orders:import",
      role: "super_admin" as const,
    };
    let matched = 0;
    let archived = 0;
    for (let i = 0; i < rows.length; i += IMPORT_MAX) {
      const batch = rows
        .slice(i, i + IMPORT_MAX)
        .map((r) => Object.fromEntries(header.map((h, j) => [h, r[j] ?? ""])));
      const res = await records.importCsv(by, source, toCsv(header, batch));
      matched += res.matched.length;
      archived += res.archived.length;
      for (const s of res.skipped) console.warn(`row ${i + s.row}: skipped (${s.reason})`);
      console.warn(`Matched: ${res.matched.join(", ") || "none"}`);
      if (res.archived.length) console.warn(`Archived: ${res.archived.join(", ")}`);
    }
    console.warn(
      `${rows.length} row(s) from "${source}": ${matched} attached to orders, ${archived} archived.`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
