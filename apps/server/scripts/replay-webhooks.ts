/**
 * Re-enqueues webhook events that were stored but never processed (the
 * worker was down, or the handler kept failing). Handlers are idempotent, so
 * replaying a processed event is harmless; by default only unprocessed ones
 * older than 5 minutes are picked.
 *
 *   pnpm --filter @eswear/server webhooks:replay                         # list unprocessed
 *   pnpm --filter @eswear/server webhooks:replay -- --run                # re-enqueue them
 *   pnpm --filter @eswear/server webhooks:replay -- --event pay_X --run  # one event (by provider event id), even if processed
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { getModelToken } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { QueueName } from "../src/infra/queue/queue-names";
import { QueueService } from "../src/infra/queue/queue.service";
import { WebhookEventDoc } from "../src/infra/webhooks/webhook-event.schema";

const QUEUE = {
  razorpay: QueueName.WebhooksRazorpay,
  courier: QueueName.CourierUpdates,
  shiprocket: QueueName.CourierUpdates, // old rows from before Shiprocket was removed
} as const;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  loadDotenv();
  const run = process.argv.includes("--run");
  const eventId = arg("event");
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const events = app.get<Model<WebhookEventDoc>>(getModelToken(WebhookEventDoc.name));
    const filter = eventId
      ? { eventId }
      : { processedAt: { $exists: false }, receivedAt: { $lte: new Date(Date.now() - 5 * 60_000) } };
    const rows = await events.find(filter).sort({ receivedAt: 1 }).limit(500).lean();
    if (!rows.length) {
      console.warn(
        eventId ? `No webhook event ${eventId}` : "Nothing to replay: every webhook was processed.",
      );
      return;
    }
    for (const e of rows) {
      console.warn(
        `${e.receivedAt.toISOString()}  ${e.provider.padEnd(10)} ${e.type.padEnd(22)} ${e.eventId}${e.processedAt ? "  (processed)" : ""}`,
      );
    }
    if (!run) {
      console.warn(`${rows.length} event(s). Add --run to re-enqueue.`);
      return;
    }
    const queues = app.get(QueueService);
    for (const e of rows) {
      const { _id, receivedAt: _r, processedAt: _p, ...hook } = e;
      // A fresh job id: BullMQ keeps the original one and would ignore a duplicate.
      await queues.add(
        QUEUE[e.provider],
        e.type,
        { webhookEventId: _id.toString(), ...hook },
        {
          jobId: `${e.provider}__${e.eventId}__replay-${Date.now()}`,
        },
      );
    }
    console.warn(`Re-enqueued ${rows.length} event(s); the worker processes them now.`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
