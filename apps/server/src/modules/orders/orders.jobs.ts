import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import type { OutboxEventMap } from "@eswear/shared";
import { OutboxHandler } from "../../infra/outbox/outbox-handler.decorator";
import { QueueProcessor } from "../../infra/queue/queue.decorators";
import { QueueName } from "../../infra/queue/queue-names";
import { WebhookIntakeService } from "../../infra/webhooks/webhook-intake.service";
import type { RazorpayPaymentEntity } from "../payments/payments.service";
import { PaymentsService } from "../payments/payments.service";
import { RefillEngine } from "../refill/refill.engine";
import { RefillService } from "../refill/refill.service";
import { ReturnsService } from "../returns/returns.service";
import { CheckoutService } from "./checkout.service";

interface RazorpayJob {
  webhookEventId: string;
  type: string;
  payload: {
    payload?: {
      payment?: { entity?: RazorpayPaymentEntity };
      refund?: { entity?: { id: string; status: string } };
    };
  };
}

/** Worker: Razorpay webhooks and expired stock holds. */
@Injectable()
export class OrdersJobs {
  private readonly logger = new Logger(OrdersJobs.name);

  constructor(
    private readonly checkout: CheckoutService,
    private readonly payments: PaymentsService,
    private readonly intake: WebhookIntakeService,
    private readonly returns: ReturnsService,
    private readonly refill: RefillService,
    private readonly engine: RefillEngine,
  ) {}

  @QueueProcessor(QueueName.WebhooksRazorpay)
  async onRazorpay(job: Job<RazorpayJob>): Promise<void> {
    const { type, payload, webhookEventId } = job.data;
    const payment = payload.payload?.payment?.entity;
    switch (type) {
      case "payment.captured":
      case "order.paid":
        if (!payment) break;
        // A ₹1 Refill mandate registration has no order.
        if ((await this.payments.findByRazorpayOrder(payment.order_id))?.purpose === "mandate")
          await this.refill.onMandatePayment(payment);
        else await this.checkout.completePayment(payment);
        break;
      case "payment.failed":
        if (!payment) break;
        await this.checkout.paymentFailed(payment);
        {
          // A Refill box charge: retry tomorrow or pause the plan (T16).
          const doc = await this.payments.findByRazorpayOrder(payment.order_id);
          if (doc?.purpose === "refill" && doc.orderId) {
            await this.engine.onChargeFailed(
              doc.orderId.toString(),
              payment.error_description ?? "Charge declined",
            );
          }
        }
        break;
      case "refund.processed":
      case "refund.failed": {
        const refund = payload.payload?.refund?.entity;
        if (refund) {
          const status = type === "refund.processed" ? "processed" : "failed";
          await this.payments.updateRefund(refund.id, status);
          await this.returns.onRefundUpdate(refund.id, status);
        }
        break;
      }
      default:
        this.logger.debug(`Ignoring Razorpay event ${type}`);
    }
    await this.intake.markProcessed(webhookEventId);
  }

  @OutboxHandler("StockReservationExpired")
  async onHoldExpired(payload: OutboxEventMap["StockReservationExpired"]): Promise<void> {
    await this.checkout.expire(payload.orderId);
  }
}
