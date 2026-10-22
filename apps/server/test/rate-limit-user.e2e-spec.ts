import type { TestingModule } from "@nestjs/testing";
import { createTestApp, createTestWorker, type TestApp, useTestEnv } from "./support/create-test-app";
import { type Client, signedInClient } from "./support/users";

/**
 * T20: `key: "user"` limits count per account even though the global
 * rate-limit guard runs before the route's SessionGuard. Two people behind
 * one IP (office, mobile carrier NAT) get separate budgets.
 */
describe("T20 per-user rate limits", () => {
  let t: TestApp;
  let worker: TestingModule;

  beforeAll(async () => {
    await useTestEnv({ EMAIL_PROVIDER: "memory", SMS_PROVIDER: "memory", WHATSAPP_PROVIDER: "memory" });
    t = await createTestApp();
    worker = await createTestWorker();
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });

  // Same client IP for both users.
  const share = (c: Client) =>
    c.agent
      .post("/v1/me/wishlist/share")
      .set("X-Forwarded-For", "10.200.0.1")
      .set("Origin", "http://localhost:3000");

  it("counts by the signed-in user, not the shared IP", async () => {
    const a = await signedInClient(t, "rl-a@example.com");
    const b = await signedInClient(t, "rl-b@example.com");
    // wishlist share: 10 per user per hour.
    for (let i = 0; i < 10; i++) await share(a).expect(200);
    await share(a).expect(429);
    await share(b).expect(200);
  });
});
