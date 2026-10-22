import { Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { DiscoveryService, MetadataScanner, Reflector } from "@nestjs/core";
import type { Job } from "bullmq";
import type { OutboxEventType } from "@eswear/shared";
import { QueueProcessor } from "../queue/queue.decorators";
import { QueueName } from "../queue/queue-names";
import { OUTBOX_HANDLER } from "./outbox-handler.decorator";

type OutboxJob = { eventId: string; type: OutboxEventType; payload: unknown };
type Handler = (payload: unknown, meta: { eventId: string }) => Promise<unknown>;

/**
 * Worker-only. Runs the @OutboxHandler methods for each relayed event.
 * If any handler throws, BullMQ retries the job (handlers are idempotent).
 */
@Injectable()
export class OutboxDispatcherService implements OnApplicationBootstrap {
  private readonly logger = new Logger("OutboxDispatcher");
  private readonly handlers = new Map<string, { name: string; fn: Handler }[]>();

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
  ) {}

  onApplicationBootstrap(): void {
    for (const wrapper of this.discovery.getProviders()) {
      const instance = wrapper.instance as Record<string, unknown> | undefined;
      if (!instance || typeof instance !== "object" || !wrapper.isDependencyTreeStatic()) continue;
      for (const method of this.scanner.getAllMethodNames(Object.getPrototypeOf(instance) as object)) {
        const fn = instance[method];
        if (typeof fn !== "function") continue;
        const type = this.reflector.get<OutboxEventType | undefined>(OUTBOX_HANDLER, fn);
        if (!type) continue;
        const list = this.handlers.get(type) ?? [];
        list.push({ name: `${wrapper.name}.${method}`, fn: (fn as Handler).bind(instance) });
        this.handlers.set(type, list);
      }
    }
  }

  @QueueProcessor(QueueName.Outbox)
  async handle(job: Job<OutboxJob>): Promise<void> {
    const { eventId, type, payload } = job.data;
    const handlers = this.handlers.get(type) ?? [];
    if (!handlers.length) {
      this.logger.warn(`No @OutboxHandler for ${type} (event ${eventId})`);
      return;
    }
    for (const h of handlers) {
      await h.fn(payload, { eventId });
    }
  }
}
