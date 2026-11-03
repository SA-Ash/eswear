import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import type { Job } from "bullmq";
import type { OutboxEventMap } from "@eswear/shared";
import { OutboxHandler } from "../../infra/outbox/outbox-handler.decorator";
import { QueueProcessor } from "../../infra/queue/queue.decorators";
import { QueueName } from "../../infra/queue/queue-names";
import { QueueService } from "../../infra/queue/queue.service";
import { WebhookIntakeService } from "../../infra/webhooks/webhook-intake.service";
import { RETURN_TRACKING, type ReturnTracking } from "../returns/return-tracking";
import { FulfilmentService } from "./fulfilment.service";
import { InvoiceService } from "./invoice.service";
import { OrderNotifier } from "./order-notifier";
import { OrdersService } from "./orders.service";

interface CourierJob {
  webhookEventId: string;
  payload: { awb?: string | number; current_status?: string; shipment_status?: string };
}

/** Worker: everything after payment (T13). */
@Injectable()
export class FulfilmentJobs {
  private readonly logger = new Logger(FulfilmentJobs.name);

  constructor(
    private readonly fulfilment: FulfilmentService,
    private readonly invoices: InvoiceService,
    private readonly orders: OrdersService,
    private readonly notifier: OrderNotifier,
    private readonly queues: QueueService,
    private readonly intake: WebhookIntakeService,
    @Optional() @Inject(RETURN_TRACKING) private readonly returns?: ReturnTracking,
  ) {}

  /** Confirmation message now; invoice and shipment on their own queues (retried separately). */
  @OutboxHandler("OrderPaid")
  async onPaid(payload: OutboxEventMap["OrderPaid"]): Promise<void> {
    const order = await this.orders.get(payload.orderId);
    if (!order) return;
    await this.queues.add(
      QueueName.Invoices,
      "generate",
      { orderId: payload.orderId },
      { jobId: `invoice__${payload.orderId}` },
    );
    await this.queues.add(
      QueueName.ShipmentsCreate,
      "create",
      { orderId: payload.orderId },
      { jobId: `shipment__${payload.orderId}` },
    );
    await this.fulfilment.notifyConfirmed(order);
  }

  /** Paid order cancelled (staff, or paid after the stock ran out): tell the customer. */
  @OutboxHandler("OrderCancelled")
  async onCancelled(payload: OutboxEventMap["OrderCancelled"]): Promise<void> {
    const order = await this.orders.get(payload.orderId);
    if (order) await this.notifier.orderMessage(order, "order.cancelled");
  }

  @QueueProcessor(QueueName.Invoices)
  async invoice(job: Job<{ orderId: string }>): Promise<void> {
    await this.invoices.generate(job.data.orderId);
  }

  @QueueProcessor(QueueName.ShipmentsCreate, "create")
  async shipment(job: Job<{ orderId: string }>): Promise<void> {
    await this.fulfilment.createShipment(job.data.orderId);
  }

  /** Courier status updates: forward shipments update orders, reverse pickups update returns (T14). */
  @QueueProcessor(QueueName.CourierUpdates)
  async tracking(job: Job<CourierJob>): Promise<void> {
    const awb = job.data.payload.awb ? String(job.data.payload.awb) : null;
    const status = job.data.payload.current_status ?? job.data.payload.shipment_status ?? "";
    if (awb && status) {
      const handled =
        (await this.fulfilment.applyTracking(awb, status)) ||
        (await this.returns?.applyTracking(awb, status));
      if (!handled) this.logger.warn({ awb, status }, "Tracking update for an unknown AWB");
    }
    await this.intake.markProcessed(job.data.webhookEventId);
  }
}
