import { Writable } from "node:stream";
import type { TestingModule } from "@nestjs/testing";
import pino from "pino";
import { REDACT_PATHS } from "../src/infra/logger/logger.module";
import { AlertsService, MemoryAlerts } from "../src/infra/observability/alerts.service";
import { ReadinessMonitor } from "../src/infra/observability/readiness-monitor.service";
import { scrub } from "../src/infra/observability/sentry";
import { QueueName } from "../src/infra/queue/queue-names";
import { QueueService } from "../src/infra/queue/queue.service";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { FlakyJobs } from "./support/fixtures";

describe("T20 observability", () => {
  let t: TestApp;
  let worker: TestingModule;
  const alerts = () => t.moduleRef.get(AlertsService);
  const sentFor = (key: string) => MemoryAlerts.sent.filter((a) => a.key === key);

  beforeAll(async () => {
    await useTestEnv({ EMAIL_PROVIDER: "memory", ALERT_WEBHOOK_SIGNATURE_FAILURES: "3" });
    t = await createTestApp();
    worker = await createTestWorker({ providers: [FlakyJobs] });
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });
  beforeEach(() => MemoryAlerts.reset());

  it("throttles the same alert key; other keys still go out", async () => {
    const a = { title: "Test", detail: "Something broke" };
    expect(await alerts().alert({ key: "test.one", ...a })).toBe(true);
    expect(await alerts().alert({ key: "test.one", ...a })).toBe(false);
    expect(await alerts().alert({ key: "test.two", ...a })).toBe(true);
    expect(MemoryAlerts.sent.map((x) => x.key)).toEqual(["test.one", "test.two"]);
    expect(MemoryAlerts.sent[0]).toMatchObject({ severity: "warning" });
  });

  it("a job that exhausts its retries raises one alert for its queue and name", async () => {
    const queues = worker.get(QueueService);
    for (const id of ["obs-1", "obs-2"]) {
      await queues.add(
        QueueName.ImagesProcess,
        "always-fails",
        { key: "x.jpg" },
        { attempts: 2, backoff: { type: "fixed", delay: 20 }, jobId: id },
      );
    }
    await waitFor(() => sentFor("job.failed:images.process:always-fails").length > 0, 15_000);
    await new Promise((r) => setTimeout(r, 500));
    // Two jobs failed for good; the second is throttled.
    const sent = sentFor("job.failed:images.process:always-fails");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.detail).toContain("boom");
  });

  it("a burst of bad webhook signatures alerts once", async () => {
    const bad = () =>
      t
        .http()
        .post("/v1/webhooks/razorpay")
        .set("Content-Type", "application/json")
        .set("X-Razorpay-Signature", "deadbeef")
        .send(JSON.stringify({ event: "payment.captured" }))
        .expect(400);
    await bad();
    await bad();
    expect(sentFor("webhook.signature:razorpay")).toHaveLength(0);
    for (let i = 0; i < 4; i++) await bad();
    const sent = sentFor("webhook.signature:razorpay");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ severity: "critical", context: { count: 3 } });
  });

  it("readiness monitor: healthy checks report nothing", async () => {
    expect(await worker.get(ReadinessMonitor).check()).toEqual([]);
    expect(MemoryAlerts.sent).toEqual([]);
  });

  it("logs redact secrets; Sentry events drop bodies, cookies and auth headers", () => {
    const lines: string[] = [];
    const log = pino(
      { redact: { paths: REDACT_PATHS, censor: "[redacted]" } },
      new Writable({
        write(chunk: Buffer, _e, cb) {
          lines.push(chunk.toString());
          cb();
        },
      }),
    );
    log.info(
      { password: "hunter2", body: { otp: "123456", card: { number: "4111" } }, user: { id: "u1" } },
      "x",
    );
    const line = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(line).toMatchObject({
      password: "[redacted]",
      body: { otp: "[redacted]", card: "[redacted]" },
      user: { id: "u1" },
    });

    const event = scrub({
      request: {
        method: "POST",
        url: "https://api.eswear.in/v1/auth/login?next=/x",
        data: { password: "hunter2" },
        cookies: { es_at: "jwt" },
        headers: { cookie: "es_at=jwt", authorization: "Bearer x", "user-agent": "jest" },
      },
      user: { email: "a@b.co" },
    });
    expect(event).toEqual({
      request: {
        method: "POST",
        url: "https://api.eswear.in/v1/auth/login",
        headers: { "user-agent": "jest" },
      },
    });
  });
});
