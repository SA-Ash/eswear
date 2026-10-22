import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { DiscoveryService, MetadataScanner, Reflector } from "@nestjs/core";
import { type Job, Worker } from "bullmq";
import { jobContext } from "../logger/job-context";
import { AlertsService } from "../observability/alerts.service";
import { captureError } from "../observability/sentry";
import { QUEUE_PROCESSOR, type QueueProcessorMeta, SCHEDULE, type ScheduleMeta } from "./queue.decorators";
import { QueueName } from "./queue-names";
import { QueueService } from "./queue.service";

type Handler = (job: Job) => Promise<unknown>;

/** Dead-letter job id for a failed job (BullMQ job ids can't contain ":"). */
export const deadLetterJobId = (queue: QueueName, jobId: string | undefined) => `${queue}__${jobId}`;
type QueueHandlers = { any?: Handler; byName: Map<string, Handler> };

/**
 * Worker-process only. Finds every @QueueProcessor and @Schedule method,
 * starts one BullMQ Worker per queue, registers cron schedules (removing
 * schedules that no longer exist in code) and moves jobs that exhaust their
 * retries to the dead-letter queue.
 */
@Injectable()
export class WorkerHostService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger("Worker");
  private readonly workers: Worker[] = [];

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
    private readonly queues: QueueService,
    private readonly alerts: AlertsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const processors = new Map<QueueName, QueueHandlers>();
    const schedules = new Map<string, { meta: ScheduleMeta; run: Handler }>();

    for (const wrapper of this.discovery.getProviders()) {
      const instance = wrapper.instance as Record<string, unknown> | undefined;
      if (!instance || typeof instance !== "object" || !wrapper.isDependencyTreeStatic()) continue;
      const proto = Object.getPrototypeOf(instance) as object;
      for (const method of this.scanner.getAllMethodNames(proto)) {
        const fn = instance[method];
        if (typeof fn !== "function") continue;
        const handler = (fn as Handler).bind(instance);

        const proc = this.reflector.get<QueueProcessorMeta | undefined>(QUEUE_PROCESSOR, fn);
        if (proc) {
          const entry: QueueHandlers = processors.get(proc.queue) ?? { byName: new Map() };
          if (proc.jobName) entry.byName.set(proc.jobName, handler);
          else entry.any = handler;
          processors.set(proc.queue, entry);
        }

        const sched = this.reflector.get<ScheduleMeta | undefined>(SCHEDULE, fn);
        if (sched) {
          if (schedules.has(sched.name)) throw new Error(`Duplicate @Schedule name "${sched.name}"`);
          schedules.set(sched.name, { meta: sched, run: handler });
        }
      }
    }

    // Cron jobs are delivered as jobs on the scheduler queue.
    if (schedules.size) {
      processors.set(QueueName.Scheduler, {
        byName: new Map([...schedules].map(([name, s]) => [name, s.run])),
      });
    }
    await this.syncSchedules(schedules);

    for (const [queue, entry] of processors) {
      this.start(queue, async (job) => {
        const handler = entry.byName.get(job.name) ?? entry.any;
        if (!handler) throw new Error(`No processor for job "${job.name}" on queue "${queue}"`);
        return jobContext.run({ queue, job: job.name, jobId: job.id }, () => handler(job));
      });
    }
    this.logger.log(
      `Processing ${processors.size} queue(s): ${[...processors.keys()].join(", ") || "none"}; ${schedules.size} schedule(s)`,
    );
  }

  private start(queue: QueueName, process: Handler) {
    const worker = new Worker(queue, process, {
      connection: this.queues.connection(),
      prefix: this.queues.prefix,
      concurrency: 5,
    });
    worker.on("failed", (job, err) => {
      if (!job) return;
      const attempts = job.opts.attempts ?? 1;
      // UnrecoverableError (e.g. a permanently invalid phone) stops retries early.
      const final = err.name === "UnrecoverableError" || job.attemptsMade >= attempts;
      if (!final) {
        this.logger.warn(
          `${queue}/${job.name}#${job.id} failed (attempt ${job.attemptsMade}/${attempts}): ${err.message}`,
        );
        return;
      }
      this.logger.error(`${queue}/${job.name}#${job.id} failed permanently: ${err.message}`);
      this.onFinalFailure(queue, job, err);
      void this.queues
        .add(
          QueueName.DeadLetter,
          job.name,
          {
            queue,
            jobId: job.id,
            name: job.name,
            data: job.data as unknown,
            failedReason: err.message,
            stack: err.stack,
            failedAt: new Date().toISOString(),
          },
          {
            attempts: 1,
            removeOnComplete: false,
            removeOnFail: false,
            jobId: deadLetterJobId(queue, job.id),
          },
        )
        .catch((e: Error) => this.logger.error(`Could not dead-letter ${queue}#${job.id}: ${e.message}`));
    });
    worker.on("error", (err) => this.logger.warn(`Worker ${queue}: ${err.message}`));
    this.workers.push(worker);
  }

  /** Sentry + an ops alert (throttled per queue/job name) for a job that is out of retries. */
  private onFinalFailure(queue: QueueName, job: Job, err: Error) {
    captureError(err, { queue, job: job.name, jobId: job.id, attempts: String(job.attemptsMade) });
    const webhook = queue.startsWith("webhooks.");
    void this.alerts.alert({
      key: `job.failed:${queue}:${job.name}`,
      severity: webhook ? "critical" : "warning",
      title: webhook
        ? `Webhook processing failed (${queue})`
        : `Job failed after retries: ${queue}/${job.name}`,
      detail: `Job ${job.id} gave up after ${job.attemptsMade} attempt(s): ${err.message}. It is in the dead-letter queue.${
        webhook ? " Runbook: docs/runbooks/failed-payment-webhook.md" : ""
      }`,
      context: { queue, job: job.name, jobId: job.id },
    });
  }

  private async syncSchedules(schedules: Map<string, { meta: ScheduleMeta }>) {
    const queue = this.queues.queue(QueueName.Scheduler);
    for (const { meta } of schedules.values()) {
      await queue.upsertJobScheduler(
        meta.name,
        { pattern: meta.cron, tz: meta.tz },
        { name: meta.name, data: {}, opts: { attempts: 3, backoff: { type: "exponential", delay: 5000 } } },
      );
    }
    for (const existing of await queue.getJobSchedulers()) {
      const id = existing.key;
      if (id && !schedules.has(id)) await queue.removeJobScheduler(id);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled(this.workers.map((w) => w.close()));
  }
}
