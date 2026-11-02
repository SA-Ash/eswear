import { randomBytes } from "node:crypto";
import type { DynamicModule, ModuleMetadata, Provider, Type } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test, type TestingModule } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/bootstrap";
import { WorkerModule } from "../../src/worker.module";
import { applyMigrations } from "./migrations";

type Imports = Array<Type | DynamicModule>;

/**
 * Points the process at a brand-new database (migrations applied) and a
 * unique Redis prefix. Call once per test file, before createTestApp /
 * createTestWorker, so the API and worker share the same environment.
 */
export async function useTestEnv(
  overrides: Record<string, string> = {},
): Promise<{ mongoUrl: string; prefix: string }> {
  const id = randomBytes(4).toString("hex");
  const url = new URL(process.env.E2E_MONGO_URI!);
  url.pathname = `/e2e_${id}`;
  const mongoUrl = url.toString();
  const prefix = `e2e-${id}`;
  Object.assign(process.env, {
    NODE_ENV: "test",
    MONGO_URL: mongoUrl,
    REDIS_URL: process.env.E2E_REDIS_URL,
    REDIS_PREFIX: prefix,
    WEB_ORIGINS: "http://localhost:3000",
    OUTBOX_RELAY_INTERVAL_MS: "100",
    // Tests cover the full rules (₹79 delivery, ₹99 express, COD); the launch turns them off.
    FREE_DELIVERY: "false",
    COD_ENABLED: "true",
    EXPRESS_DELIVERY_ENABLED: "true",
    RETURNS_ENABLED: "true",
    // The moderation flow is what the review tests cover; launch publishes at once.
    REVIEWS_AUTO_APPROVE: "false",
    ...overrides,
  });
  await applyMigrations(mongoUrl);
  return { mongoUrl, prefix };
}

export interface TestApp {
  app: NestExpressApplication;
  moduleRef: TestingModule;
  http: () => ReturnType<typeof request>;
  close: () => Promise<void>;
}

/** The real HTTP pipeline (same bootstrap as main.api.ts) plus optional test-only controllers. */
export async function createTestApp(
  extra: {
    imports?: Imports;
    controllers?: ModuleMetadata["controllers"];
    providers?: Provider[];
    /** Replace app providers, e.g. `[{ provide: GOOGLE_VERIFIER, useValue: fake }]`. */
    overrides?: Array<{ provide: unknown; useValue: unknown }>;
  } = {},
): Promise<TestApp> {
  const builder = Test.createTestingModule({
    imports: [AppModule, ...(extra.imports ?? [])],
    controllers: extra.controllers ?? [],
    providers: extra.providers ?? [],
  });
  for (const o of extra.overrides ?? []) builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, bufferLogs: true });
  configureApp(app);
  await app.init();
  return {
    app,
    moduleRef,
    http: () => request(app.getHttpServer()),
    close: () => app.close(),
  };
}

/** The worker process (relay, processors, schedules) with extra test providers. */
export async function createTestWorker(
  extra: { imports?: Imports; providers?: Provider[] } = {},
): Promise<TestingModule> {
  const moduleRef = await Test.createTestingModule({
    imports: [WorkerModule, ...(extra.imports ?? [])],
    providers: extra.providers ?? [],
  }).compile();
  // Expected failures (retries, dead-lettering) log errors; set E2E_LOGS=1 to see them.
  if (!process.env.E2E_LOGS) moduleRef.useLogger(false);
  await moduleRef.init();
  return moduleRef;
}

/** Polls until `check` returns true (or throws after `timeoutMs`). */
export async function waitFor(
  check: () => boolean | Promise<boolean>,
  timeoutMs = 10_000,
  everyMs = 50,
): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, everyMs));
  }
  throw new Error(`waitFor: condition not met within ${timeoutMs} ms`);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
