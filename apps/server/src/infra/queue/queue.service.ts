import { Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import { type JobsOptions, Queue } from "bullmq";
import { RedisService } from "../redis/redis.module";
import { DEFAULT_JOB_OPTIONS, type QueueName } from "./queue-names";

/**
 * Enqueue background jobs. Safe to use from the API and the worker.
 *
 *   await queues.add(QueueName.Invoices, "generate", { orderId }, { jobId: `invoice:${orderId}` });
 *
 * A `jobId` makes the add idempotent (BullMQ ignores a duplicate id). Job ids
 * must not contain ":" (BullMQ reserves it); join parts with "__".
 * Inside a request, prefer writing an outbox event over calling this directly,
 * so the job only exists if the transaction commits.
 */
@Injectable()
export class QueueService implements OnApplicationShutdown {
  private readonly logger = new Logger(QueueService.name);
  private readonly queues = new Map<QueueName, Queue>();

  constructor(private readonly redis: RedisService) {}

  /** BullMQ connection options (each Queue/Worker opens its own connection). */
  connection() {
    return this.redis.create({ maxRetriesPerRequest: null });
  }

  get prefix(): string {
    return this.redis.key("bull");
  }

  queue(name: QueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, {
        connection: this.connection(),
        prefix: this.prefix,
        defaultJobOptions: DEFAULT_JOB_OPTIONS,
      });
      q.on("error", (err) => this.logger.warn(`Queue ${name}: ${err.message}`));
      this.queues.set(name, q);
    }
    return q;
  }

  add<T extends object>(queue: QueueName, jobName: string, data: T, opts: JobsOptions = {}) {
    return this.queue(queue).add(jobName, data, opts);
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled([...this.queues.values()].map((q) => q.close()));
  }
}
