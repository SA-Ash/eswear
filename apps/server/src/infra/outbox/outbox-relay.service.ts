import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { QueueName } from "../queue/queue-names";
import { QueueService } from "../queue/queue.service";
import { OutboxEventDoc } from "./outbox-event.schema";

/** How long a claimed event is leased before another relay may reclaim it. */
const CLAIM_LEASE_MS = 60_000;
const MAX_DISPATCH_ATTEMPTS = 10;

/**
 * Worker-only. Every OUTBOX_RELAY_INTERVAL_MS, claims pending events one at a
 * time with findOneAndUpdate (safe with several workers) and enqueues each on
 * the `outbox` queue with jobId = event id, so a re-relayed event is never
 * handled twice. Handlers run from the queue with BullMQ retries.
 */
@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger("OutboxRelay");
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopped = false;

  constructor(
    @InjectModel(OutboxEventDoc.name) private readonly events: Model<OutboxEventDoc>,
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    this.schedule();
    this.logger.log(`Relay running (every ${this.cfg.OUTBOX_RELAY_INTERVAL_MS} ms)`);
  }

  private schedule() {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.tick().finally(() => this.schedule());
    }, this.cfg.OUTBOX_RELAY_INTERVAL_MS);
  }

  /** Relays up to OUTBOX_BATCH_SIZE events. Returns how many were dispatched. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let dispatched = 0;
    try {
      for (let i = 0; i < this.cfg.OUTBOX_BATCH_SIZE && !this.stopped; i++) {
        const event = await this.claim();
        if (!event) break;
        await this.dispatch(event);
        dispatched++;
      }
    } catch (err) {
      this.logger.error(`Relay tick failed: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
    return dispatched;
  }

  /** Claims the oldest available pending event, or a processing one whose lease expired. */
  private claim() {
    const now = new Date();
    return this.events
      .findOneAndUpdate(
        { status: { $in: ["pending", "processing"] }, availableAt: { $lte: now } },
        {
          $set: { status: "processing", availableAt: new Date(now.getTime() + CLAIM_LEASE_MS) },
          $inc: { attempts: 1 },
        },
        { sort: { availableAt: 1 }, returnDocument: "after" },
      )
      .lean()
      .exec();
  }

  private async dispatch(event: OutboxEventDoc & { _id: unknown }) {
    const eventId = String(event._id);
    try {
      await this.queues.add(
        QueueName.Outbox,
        event.type,
        { eventId, type: event.type, payload: event.payload },
        { jobId: eventId },
      );
      await this.events.updateOne(
        { _id: event._id },
        { $set: { status: "done", dispatchedAt: new Date() }, $unset: { lastError: 1 } },
      );
    } catch (err) {
      const message = (err as Error).message;
      const failed = event.attempts >= MAX_DISPATCH_ATTEMPTS;
      const backoffMs = Math.min(60_000, 1000 * 2 ** event.attempts);
      await this.events.updateOne(
        { _id: event._id },
        {
          $set: {
            status: failed ? "failed" : "pending",
            availableAt: new Date(Date.now() + backoffMs),
            lastError: message,
          },
        },
      );
      this.logger.error(`Could not relay ${event.type} ${eventId} (attempt ${event.attempts}): ${message}`);
    }
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }
}
