/**
 * Marks a return as received at the warehouse (until a warehouse tool
 * exists). Refunds it and, with --resellable, puts the units back on sale
 * (only for unworn, unopened items: decisions.md §3).
 *
 *   pnpm --filter @eswear/server return:received -- --return RT-10001 [--resellable]
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { getModelToken } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { ReturnDoc } from "../src/modules/returns/return.schema";
import { ReturnsService } from "../src/modules/returns/returns.service";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  loadDotenv();
  const number = arg("return");
  if (!number) throw new Error("Pass --return RT-10001");
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const ret = await app.get<Model<ReturnDoc>>(getModelToken(ReturnDoc.name)).findOne({ number }).lean();
    if (!ret) throw new Error(`No return ${number}`);
    const view = await app
      .get(ReturnsService)
      .markReceived(ret._id.toString(), { resellable: process.argv.includes("--resellable") });
    console.warn(
      `${view.number}: ${view.status}, refund ${view.refund?.amount ?? 0} paise to ${view.refund?.to} (${view.refund?.status}), credit note ${view.refund?.creditNote}`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
