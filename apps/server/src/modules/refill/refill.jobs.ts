import { Injectable } from "@nestjs/common";
import type { OutboxEventMap } from "@eswear/shared";
import { OutboxHandler } from "../../infra/outbox/outbox-handler.decorator";
import { Schedule } from "../../infra/queue/queue.decorators";
import { RefillEngine } from "./refill.engine";
import { RefillService } from "./refill.service";

/** Worker: plans start from checkout orders; the engine runs the box schedule (T16). */
@Injectable()
export class RefillJobs {
  constructor(
    private readonly refill: RefillService,
    private readonly engine: RefillEngine,
  ) {}

  @OutboxHandler("OrderPaid")
  async onPaid(payload: OutboxEventMap["OrderPaid"]): Promise<void> {
    await this.refill.createFromOrder(payload.orderId); // checkout orders with Refill items
    await this.engine.onOrderPaid(payload.orderId); // renewal boxes
  }

  @OutboxHandler("OrderShipped")
  async onShipped(payload: OutboxEventMap["OrderShipped"]): Promise<void> {
    await this.engine.onOrderShipped(payload.orderId);
  }

  @OutboxHandler("OrderDelivered")
  async onDelivered(payload: OutboxEventMap["OrderDelivered"]): Promise<void> {
    await this.engine.onOrderDelivered(payload.orderId);
  }

  @Schedule("refill.generate", "0 1 * * *")
  generate() {
    return this.engine.generate();
  }

  @Schedule("refill.lock", "0 2 * * *")
  async lock() {
    await this.engine.lock();
  }

  @Schedule("refill.charge", "0 6 * * *")
  async charge() {
    await this.engine.charge();
  }

  @Schedule("refill.reminder", "0 9 * * *")
  async remind() {
    await this.engine.remind();
  }
}
