// Must stay first: starts Sentry (when SENTRY_DSN is set) before anything else loads.
import "./instrument.api";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { configureApp } from "./bootstrap";
import { ConfigError, loadConfig } from "./config/app-config";
import { loadDotenv } from "./config/load-dotenv";

async function main() {
  loadDotenv();
  loadConfig(); // fail fast, before any connection is attempted
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    bufferLogs: true,
  });
  const cfg = configureApp(app);
  await app.listen(cfg.API_PORT);
}

main().catch((err: unknown) => {
  console.error(err instanceof ConfigError ? err.message : err);
  process.exit(1);
});
