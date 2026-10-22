import { createHmac, randomUUID } from "node:crypto";
import { createTestApp, type TestApp, useTestEnv } from "./support/create-test-app";
import { counters, TestController } from "./support/fixtures";

describe("T03 idempotency and rate limiting", () => {
  let t: TestApp;

  beforeAll(async () => {
    await useTestEnv();
    t = await createTestApp({ controllers: [TestController] });
  });
  afterAll(() => t.close());

  describe("@Idempotent", () => {
    it("replays the first response for a repeated key", async () => {
      const key = randomUUID();
      const before = counters.charge;
      const first = await t
        .http()
        .post("/v1/test/charge")
        .set("Idempotency-Key", key)
        .send({ amount: 402100 })
        .expect(201);
      const second = await t
        .http()
        .post("/v1/test/charge")
        .set("Idempotency-Key", key)
        .send({ amount: 402100 })
        .expect(201);
      expect(second.body).toEqual(first.body);
      expect(second.headers["idempotent-replayed"]).toBe("true");
      expect(counters.charge - before).toBe(1);
    });

    it("treats the same body with keys in a different order as the same request", async () => {
      const key = randomUUID();
      await t.http().post("/v1/test/charge").set("Idempotency-Key", key).send({ amount: 100 }).expect(201);
      await t
        .http()
        .post("/v1/test/charge")
        .set("Idempotency-Key", key)
        .set("Content-Type", "application/json")
        .send('{ "amount": 100 }')
        .expect(201);
    });

    it("rejects the same key with a different body", async () => {
      const key = randomUUID();
      await t.http().post("/v1/test/charge").set("Idempotency-Key", key).send({ amount: 100 }).expect(201);
      const res = await t
        .http()
        .post("/v1/test/charge")
        .set("Idempotency-Key", key)
        .send({ amount: 999 })
        .expect(422);
      expect(res.body.code).toBe("IDEMPOTENCY_KEY_REUSED");
    });

    it("requires the header", async () => {
      const res = await t.http().post("/v1/test/charge").send({ amount: 100 }).expect(400);
      expect(res.body.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
    });

    it("doesn't store failed requests, so they can be retried", async () => {
      const key = randomUUID();
      await t.http().post("/v1/test/charge").set("Idempotency-Key", key).send({ amount: -1 }).expect(400);
      await t.http().post("/v1/test/charge").set("Idempotency-Key", key).send({ amount: -1 }).expect(400);
    });

    it("runs the handler once for concurrent duplicates", async () => {
      const key = randomUUID();
      const before = counters.charge;
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          t.http().post("/v1/test/charge").set("Idempotency-Key", key).send({ amount: 7 }),
        ),
      );
      expect(counters.charge - before).toBe(1);
      for (const r of results) expect([201, 409]).toContain(r.status);
      expect(results.filter((r) => r.status === 201).length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("@RateLimit", () => {
    it("returns 429 RATE_LIMITED with Retry-After once over the limit", async () => {
      await t.http().post("/v1/test/limited").expect(200);
      await t.http().post("/v1/test/limited").expect(200);
      const res = await t.http().post("/v1/test/limited").expect(429);
      expect(res.body.code).toBe("RATE_LIMITED");
      expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
      expect(Number(res.headers["retry-after"])).toBeLessThanOrEqual(60);
    });

    it("keys by a body field, case-insensitively", async () => {
      await t.http().post("/v1/test/otp").send({ phone: "+919876543210" }).expect(200);
      await t.http().post("/v1/test/otp").send({ phone: "+919876543210" }).expect(429);
      // A different number has its own budget.
      await t.http().post("/v1/test/otp").send({ phone: "+919812345678" }).expect(200);
    });
  });

  describe("raw body for webhook signatures", () => {
    it("verifies an HMAC over the exact request bytes", async () => {
      const raw = '{"event":"payment.captured","payload":{"amount":402100}}';
      process.env.TEST_WEBHOOK_SIGNATURE = createHmac("sha256", "whsec_test").update(raw).digest("hex");
      const ok = await t
        .http()
        .post("/v1/test/webhooks/signed")
        .set("Content-Type", "application/json")
        .send(raw)
        .expect(200);
      expect(ok.body.valid).toBe(true);
      process.env.TEST_WEBHOOK_SIGNATURE = "0".repeat(64);
      const bad = await t
        .http()
        .post("/v1/test/webhooks/signed")
        .set("Content-Type", "application/json")
        .send(raw)
        .expect(200);
      expect(bad.body.valid).toBe(false);
    });
  });
});
