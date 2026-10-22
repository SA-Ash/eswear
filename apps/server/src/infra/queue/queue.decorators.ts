import { SetMetadata } from "@nestjs/common";
import type { QueueName } from "./queue-names";

export const QUEUE_PROCESSOR = Symbol("QUEUE_PROCESSOR");
export const SCHEDULE = Symbol("SCHEDULE");

export interface QueueProcessorMeta {
  queue: QueueName;
  /** Only handle jobs with this name; omit to handle every job on the queue. */
  jobName?: string;
}

/**
 * Marks a provider method as the handler for jobs on a queue. Runs in the
 * worker process only. Must be idempotent (jobs can run more than once).
 *
 *   @QueueProcessor(QueueName.Invoices)
 *   async handle(job: Job<InvoiceJob>) { … }
 */
export const QueueProcessor = (queue: QueueName, jobName?: string) =>
  SetMetadata<symbol, QueueProcessorMeta>(QUEUE_PROCESSOR, { queue, jobName });

export interface ScheduleMeta {
  name: string;
  cron: string;
  tz: string;
}

/**
 * Registers a method as a cron job (BullMQ job scheduler, so only one worker
 * runs each tick even with several worker replicas).
 *
 *   @Schedule("refill.lock", "0 2 * * *", { tz: "Asia/Kolkata" })
 *   async lockBoxes() { … }
 */
export const Schedule = (name: string, cron: string, opts: { tz?: string } = {}) =>
  SetMetadata<symbol, ScheduleMeta>(SCHEDULE, { name, cron, tz: opts.tz ?? "Asia/Kolkata" });
