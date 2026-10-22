import { getConnectionToken, getModelToken } from "@nestjs/mongoose";
import type { Connection, Model } from "mongoose";
import { Counter } from "../src/infra/mongo/counter.schema";
import { CountersService } from "../src/infra/mongo/counters.service";
import { MongoTx } from "../src/infra/mongo/mongo-tx.service";
import { createTestApp, type TestApp, useTestEnv } from "./support/create-test-app";
import { TestController } from "./support/fixtures";

describe("T02 core infrastructure", () => {
  let t: TestApp;

  beforeAll(async () => {
    await useTestEnv();
    t = await createTestApp({ controllers: [TestController] });
  });
  afterAll(() => t.close());

  describe("health", () => {
    it("GET /health is up without touching dependencies", async () => {
      const res = await t.http().get("/health").expect(200);
      expect(res.body).toEqual({ status: "ok" });
    });

    it("GET /ready checks Mongo and Redis", async () => {
      const res = await t.http().get("/ready").expect(200);
      expect(res.body).toEqual({ status: "ok", checks: { mongo: "up", redis: "up" } });
    });
  });

  describe("request pipeline", () => {
    it("echoes or assigns x-request-id", async () => {
      const mine = await t.http().get("/health").set("x-request-id", "abc-123").expect(200);
      expect(mine.headers["x-request-id"]).toBe("abc-123");
      const assigned = await t.http().get("/health").expect(200);
      expect(assigned.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("serves routes under /v1", async () => {
      await t.http().post("/test/echo").send({ pin: "500011", qty: 1 }).expect(404);
      await t.http().post("/v1/test/echo").send({ pin: "500011", qty: 1 }).expect(200);
    });

    it("sets security headers", async () => {
      const res = await t.http().get("/health");
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["x-powered-by"]).toBeUndefined();
    });
  });

  describe("errors", () => {
    it("returns zod validation errors with fields", async () => {
      const res = await t.http().post("/v1/test/echo").send({ pin: "12", qty: 0 }).expect(400);
      expect(res.body.code).toBe("VALIDATION_FAILED");
      expect(res.body.fields).toEqual({ pin: "6-digit PIN", qty: expect.any(String) });
    });

    it("returns AppException as { code, message, fields }", async () => {
      const res = await t.http().get("/v1/test/app-error").expect(409);
      expect(res.body).toEqual({ code: "CONFLICT", message: "Already exists", fields: { email: "taken" } });
    });

    it("hides unexpected errors", async () => {
      const res = await t.http().get("/v1/test/crash").expect(500);
      expect(res.body).toEqual({ code: "INTERNAL", message: expect.any(String) });
      expect(JSON.stringify(res.body)).not.toContain("secret internals");
    });

    it("returns NOT_FOUND for unknown routes", async () => {
      const res = await t.http().get("/v1/nope").expect(404);
      expect(res.body.code).toBe("NOT_FOUND");
    });
  });

  describe("origin check", () => {
    it("blocks mutating requests from unknown origins", async () => {
      const res = await t
        .http()
        .post("/v1/test/echo")
        .set("Origin", "https://evil.example")
        .send({ pin: "500011", qty: 1 })
        .expect(403);
      expect(res.body.code).toBe("ORIGIN_NOT_ALLOWED");
    });

    it("allows the web origin and requests without Origin", async () => {
      await t
        .http()
        .post("/v1/test/echo")
        .set("Origin", "http://localhost:3000")
        .send({ pin: "500011", qty: 1 })
        .expect(200);
      await t.http().post("/v1/test/echo").send({ pin: "500011", qty: 1 }).expect(200);
    });

    it("never blocks reads", async () => {
      await t.http().get("/health").set("Origin", "https://evil.example").expect(200);
    });
  });

  describe("MongoTx", () => {
    const coll = () => t.app.get<Connection>(getConnectionToken()).collection("tx_probe");

    it("commits all writes together", async () => {
      await t.app.get(MongoTx).run(async (session) => {
        await coll().insertOne({ name: "a" }, { session });
        await coll().insertOne({ name: "b" }, { session });
      });
      expect(await coll().countDocuments({ name: { $in: ["a", "b"] } })).toBe(2);
    });

    it("rolls back every write when the callback throws", async () => {
      await expect(
        t.app.get(MongoTx).run(async (session) => {
          await coll().insertOne({ name: "rolled-back" }, { session });
          throw new Error("abort");
        }),
      ).rejects.toThrow("abort");
      expect(await coll().countDocuments({ name: "rolled-back" })).toBe(0);
    });

    it("returns the callback's value", async () => {
      await expect(t.app.get(MongoTx).run(async () => 42)).resolves.toBe(42);
    });
  });

  describe("CountersService", () => {
    it("hands out unique, increasing numbers under concurrency", async () => {
      const counters = t.app.get(CountersService);
      const values = await Promise.all(Array.from({ length: 25 }, () => counters.next("order")));
      expect(new Set(values).size).toBe(25);
      expect(Math.max(...values)).toBe(25);
    });

    it("doesn't consume a number when the transaction rolls back", async () => {
      const counters = t.app.get(CountersService);
      await expect(
        t.app.get(MongoTx).run(async (session) => {
          await counters.next("invoice", session);
          throw new Error("abort");
        }),
      ).rejects.toThrow();
      expect(await counters.next("invoice")).toBe(1);
      const model = t.app.get<Model<Counter>>(getModelToken(Counter.name));
      expect((await model.findById("invoice").lean())?.seq).toBe(1);
    });
  });

  describe("OpenAPI", () => {
    it("serves the document with zod-derived schemas", async () => {
      const res = await t.http().get("/docs/openapi.json").expect(200);
      expect(res.body.info.title).toBe("ØSwear API");
      expect(Object.keys(res.body.paths)).toEqual(
        expect.arrayContaining(["/health", "/ready", "/v1/test/echo"]),
      );
    });
  });
});
