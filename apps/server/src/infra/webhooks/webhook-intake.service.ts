import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { mongo, type Model } from "mongoose";
import type { QueueName } from "../queue/queue-names";
import { QueueService } from "../queue/queue.service";
import { type WebhookProvider, WebhookEventDoc } from "./webhook-event.schema";

export interface IncomingWebhook {
  provider: WebhookProvider;
  /** Provider's unique event id (dedupe key). */
  eventId: string;
  type: string;
  payload: Record<string, unknown>;
}

/**
 * Webhook pattern: verify signature in the controller → `intake()` stores the
 * event (deduped on provider + eventId) and enqueues it → reply 200 quickly.
 * The worker processor does the real work and calls `markProcessed`.
 */
@Injectable()
export class WebhookIntakeService {
  constructor(
    @InjectModel(WebhookEventDoc.name) private readonly events: Model<WebhookEventDoc>,
    private readonly queues: QueueService,
  ) {}

  /** Returns `duplicate: true` (and enqueues nothing) if this event was already received. */
  async intake(queue: QueueName, hook: IncomingWebhook): Promise<{ duplicate: boolean; id?: string }> {
    let id: string;
    try {
      const doc = await this.events.create({ ...hook, receivedAt: new Date() });
      id = doc._id.toString();
    } catch (err) {
      if (err instanceof mongo.MongoServerError && err.code === 11000) return { duplicate: true };
      throw err;
    }
    await this.queues.add(
      queue,
      hook.type,
      { webhookEventId: id, ...hook },
      { jobId: `${hook.provider}__${hook.eventId}` },
    );
    return { duplicate: false, id };
  }

  async markProcessed(webhookEventId: string): Promise<void> {
    await this.events.updateOne({ _id: webhookEventId }, { $set: { processedAt: new Date() } });
  }
}
