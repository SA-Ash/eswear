import type { TestingModule } from "@nestjs/testing";
import { QueueName } from "../src/infra/queue/queue-names";
import { deadLetterJobId } from "../src/infra/queue/worker-host.service";
import { QueueService } from "../src/infra/queue/queue.service";
import { WebhookIntakeService } from "../src/infra/webhooks/webhook-intake.service";
import { createTestWorker, useTestEnv, waitFor } from "./support/create-test-app";
import { FlakyJobs } from "./support/fixtures";

describe("T03 queues, scheduler, webhooks", () => {
  let worker: TestingModule;

  beforeAll(async () => {
    await useTestEnv();
    worker = await createTestWorker({ providers: [FlakyJobs] });
  });
  afterAll(() => worker.close());

  it("retries a failing job, then moves it to the dead-letter queue", async () => {
    const queues = worker.get(QueueService);
    await queues.add(
      QueueName.ImagesProcess,
      "always-fails",
      { key: "avatar.jpg" },
      { attempts: 3, backoff: { type: "fixed", delay: 50 }, jobId: "img-1" },
    );
    const dlq = queues.queue(QueueName.DeadLetter);
    await waitFor(
      async () => (await dlq.getJob(deadLetterJobId(QueueName.ImagesProcess, "img-1"))) != null,
      15_000,
    );
    expect(FlakyJobs.attempts).toBe(3);
    const dead = await dlq.getJob(deadLetterJobId(QueueName.ImagesProcess, "img-1"));
    expect(dead?.data).toMatchObject({
      queue: "images.process",
      name: "always-fails",
      data: { key: "avatar.jpg" },
      failedReason: "boom",
    });
  });

  it("registers @Schedule cron jobs as BullMQ job schedulers", async () => {
    const schedulers = await worker.get(QueueService).queue(QueueName.Scheduler).getJobSchedulers();
    expect(schedulers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "test.tick", pattern: "*/5 * * * *", tz: "Asia/Kolkata" }),
      ]),
    );
  });

  it("stores a webhook once and enqueues it once", async () => {
    const intake = worker.get(WebhookIntakeService);
    const hook = {
      provider: "razorpay" as const,
      eventId: "evt_123",
      type: "payment.captured",
      payload: { amount: 402100 },
    };
    const first = await intake.intake(QueueName.WebhooksRazorpay, hook);
    const second = await intake.intake(QueueName.WebhooksRazorpay, hook);
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    const queue = worker.get(QueueService).queue(QueueName.WebhooksRazorpay);
    expect(await queue.getJob("razorpay__evt_123")).toBeTruthy();
    // The Razorpay processor (T12) may already have consumed it: count every state.
    const counts = await queue.getJobCounts("waiting", "active", "completed", "failed", "delayed");
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(1);
  });
});
