// Must stay first: starts Sentry (when SENTRY_DSN is set) before anything else loads.
import "./instrument.worker";
import "reflect-metadata";
import { Logger as NestLogger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { ConfigError, loadConfig } from "./config/app-config";
import { loadDotenv } from "./config/load-dotenv";
import { WorkerModule } from "./worker.module";

async function main() {
  loadDotenv();
  loadConfig();
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  await app.init();
  new NestLogger("Worker").log("Worker started");
}

main().catch((err: unknown) => {
  console.error(err instanceof ConfigError ? err.message : err);
  process.exit(1);
});
