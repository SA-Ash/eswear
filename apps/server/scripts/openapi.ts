/**
 * Writes docs/api/openapi.json without needing MongoDB or Redis: the app is
 * created in preview mode (controllers and metadata only, no providers run).
 * `pnpm api:gen` then turns it into packages/api-client.
 */
import "reflect-metadata";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "../src/app.module";
import { API_PREFIX, buildOpenApiDocument } from "../src/bootstrap";

async function main() {
  // Preview mode doesn't run provider factories, but ConfigModule's factory
  // is still referenced; give it harmless values.
  process.env.MONGO_URL ??= "mongodb://localhost:27017/openapi";
  process.env.REDIS_URL ??= "redis://localhost:6379";
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    preview: true,
    logger: false,
    abortOnError: false,
  });
  app.setGlobalPrefix(API_PREFIX, { exclude: ["health", "ready"] });
  const doc = buildOpenApiDocument(app);
  const out = resolve(__dirname, "../../../../docs/api/openapi.json");
  mkdirSync(resolve(out, ".."), { recursive: true });
  writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
  console.warn(`Wrote ${out} (${Object.keys(doc.paths).length} paths)`);
  await app.close();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
