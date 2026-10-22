import { Injectable } from "@nestjs/common";
import type { OutboxEventMap } from "@eswear/shared";
import { OutboxHandler } from "../outbox/outbox-handler.decorator";
import { AlertsService } from "./alerts.service";

/** Worker: business events that page ops. */
@Injectable()
export class OpsJobs {
  constructor(private readonly alerts: AlertsService) {}

  /** Every charge attempt for a box failed; the plan waits for a new payment method. */
  @OutboxHandler("RefillPaymentFailed")
  async onRefillPaymentFailed(p: OutboxEventMap["RefillPaymentFailed"]): Promise<void> {
    await this.alerts.alert({
      key: `refill.payment_failed:${p.planId}`,
      title: "Refill plan stopped: payment failed",
      detail: `All charge attempts failed for box ${p.boxId} (plan ${p.planId}). The customer was emailed. Runbook: docs/runbooks/stuck-refill-box.md`,
      context: { planId: p.planId, boxId: p.boxId },
    });
  }
}
