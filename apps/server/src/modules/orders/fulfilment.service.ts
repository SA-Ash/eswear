import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { ErrorCode, type OrderStatus } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { OutboxService } from "../../infra/outbox/outbox.service";
import { InventoryService } from "../catalog/inventory.service";
import { PaymentsService } from "../payments/payments.service";
import { packageFor } from "../shipping/package";
import { ShippingService } from "../shipping/shipping.service";
import { stockLines } from "./checkout.service";
import { OrderNotifier } from "./order-notifier";
import type { OrderRecord } from "./order.schema";
import { OrdersService } from "./orders.service";

/** Courier status text → order status. Anything else just updates `shipment.status`. */
export function orderStatusForCourier(
  status: string,
): Extract<OrderStatus, "shipped" | "out_for_delivery" | "delivered"> | null {
  const s = status.trim().toUpperCase();
  if (s === "DELIVERED") return "delivered";
  if (s === "OUT FOR DELIVERY") return "out_for_delivery";
  if (
    ["PICKED UP", "SHIPPED", "IN TRANSIT", "REACHED AT DESTINATION HUB", "REACHED DESTINATION HUB"].includes(
      s,
    )
  )
    return "shipped";
  return null;
}

const MESSAGE_FOR: Partial<
  Record<OrderStatus, "order.shipped" | "order.out_for_delivery" | "order.delivered">
> = {
  shipped: "order.shipped",
  out_for_delivery: "order.out_for_delivery",
  delivered: "order.delivered",
};

/** After payment: shipment booking and courier updates. */
@Injectable()
export class FulfilmentService {
  private readonly logger = new Logger(FulfilmentService.name);

  constructor(
    private readonly orders: OrdersService,
    private readonly shipping: ShippingService,
    private readonly notifier: OrderNotifier,
    private readonly tx: MongoTx,
    private readonly outbox: OutboxService,
    private readonly inventory: InventoryService,
    private readonly payments: PaymentsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /**
   * `shipments.create` (worker): hands the order to the delivery provider and moves
   * it to `processing` ("Packing"). Idempotent: an order with a shipment is skipped.
   */
  async createShipment(orderId: string): Promise<void> {
    const order = await this.orders.get(orderId);
    if (!order || order.shipment?.shipmentId || order.shipment?.awb) return;
    if (!["paid", "processing"].includes(order.status)) return;
    const units = order.items.flatMap((l) =>
      l.picks.map((p) => ({
        sku: p.sku,
        units: l.qty,
        unitPrice: Math.round(l.total / (l.qty * l.pairs)),
        name: l.title,
        hsn: l.gst.hsn,
      })),
    );
    const result = await this.shipping.createShipment({
      orderNumber: order.number,
      orderDate: order.placedAt ?? order.createdAt,
      address: { ...order.shippingAddress, email: order.contact.email ?? undefined },
      buyerPhone: order.contact.phone,
      items: units.map((u) => ({
        name: u.name,
        sku: u.sku,
        units: u.units,
        sellingPricePaise: u.unitPrice,
        hsn: u.hsn,
      })),
      paymentMethod: order.payment.method === "cod" ? "cod" : "prepaid",
      totalPaise: order.totals.total,
      package: packageFor(
        units.map((u) => ({ kind: u.sku.startsWith("ACC-") ? "accessory" : "brief", units: u.units })),
      ),
    });
    const shipment = {
      shipmentId: result.shipmentId,
      awb: result.awb,
      courier: result.courierName,
      trackingUrl: null,
      status: result.awb ? "BOOKED" : "NEW",
    };
    await this.tx.run(async (session) => {
      if (order.status === "paid") {
        const note = result.awb
          ? `Shipment booked${result.courierName ? ` with ${result.courierName}` : ""}`
          : "Packing";
        await this.orders.transition(session, order._id, "processing", note, { shipment });
      } else {
        await this.orders.update(session, order._id, { shipment });
      }
    });
  }

  /**
   * A courier update for an order's AWB: records it, moves the order along
   * (via `shipped` when a step was skipped) and messages the customer once per step.
   */
  async applyTracking(awb: string, courierStatus: string): Promise<boolean> {
    const order = await this.orders.findByAwb(awb);
    if (!order) return false;
    await this.orders.update(null, order._id, { "shipment.status": courierStatus.toUpperCase() });
    const target = orderStatusForCourier(courierStatus);
    if (target) await this.advance(order, target);
    return true;
  }

  /**
   * Staff (we deliver ourselves): moves a paid order to shipped / out for
   * delivery / delivered from the admin portal, with the same messages a courier
   * update would send.
   */
  async markStatus(
    orderId: string,
    target: "shipped" | "out_for_delivery" | "delivered",
    note?: string,
  ): Promise<OrderRecord> {
    const order = await this.orders.get(orderId);
    if (!order) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Order not found");
    if (!this.path(order.status, target).length)
      throw new AppException(
        ErrorCode.INVALID_TRANSITION,
        HttpStatus.CONFLICT,
        `Order ${order.number} is ${order.status.replace(/_/g, " ")}; it can't be marked ${target.replace(/_/g, " ")}`,
      );
    return this.advance(order, target, note);
  }

  /**
   * Staff: cancels a paid order that hasn't shipped. Stock goes back, a prepaid
   * payment is refunded in full through Razorpay, and the customer gets
   * `order.cancelled` (OrderCancelled outbox event).
   */
  async cancel(orderId: string, reason: string): Promise<{ order: OrderRecord; refundedPaise: number }> {
    const order = await this.orders.get(orderId);
    if (!order) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Order not found");
    if (!["paid", "processing"].includes(order.status))
      throw new AppException(
        ErrorCode.INVALID_TRANSITION,
        HttpStatus.CONFLICT,
        order.status === "cancelled"
          ? `Order ${order.number} is already cancelled`
          : `Order ${order.number} is ${order.status.replace(/_/g, " ")}; only orders that haven't shipped can be cancelled`,
      );
    const cancelled = await this.tx.run(async (session) => {
      const updated = await this.orders.transition(session, order._id, "cancelled", `Cancelled: ${reason}`);
      for (const l of stockLines(order.items))
        await this.inventory.restock(session, l.sku, l.qty, "restock", order.number);
      await this.outbox.add(session, {
        type: "OrderCancelled",
        payload: { orderId: order._id.toString(), userId: order.userId.toString(), reason },
      });
      return updated;
    });

    const payment = await this.payments.refundableForOrder(order._id);
    if (!payment) return { order: cancelled, refundedPaise: 0 };
    const already = payment.refunds
      .filter((r) => r.status !== "failed")
      .reduce((n, r) => n + r.amountPaise, 0);
    const amount = payment.amountPaise - already;
    if (amount <= 0) return { order: cancelled, refundedPaise: 0 };
    try {
      await this.payments.refund(payment._id, amount, `cancelled: ${reason}`);
    } catch (err) {
      this.logger.error({ err, order: order.number }, "Cancelled, but the refund failed");
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        `Order ${order.number} is cancelled, but the refund didn't go through (${(err as Error).message}). Refund it from the Payment card.`,
      );
    }
    await this.orders.update(null, order._id, {
      "payment.status": already + amount >= payment.amountPaise ? "refunded" : "partially_refunded",
      "totals.refunded": (order.totals.refunded ?? 0) + amount,
    });
    return { order: (await this.orders.get(orderId)) ?? cancelled, refundedPaise: amount };
  }

  /** Walks the order to `target` (via `shipped` when a step is skipped), messaging the customer once. */
  private async advance(order: OrderRecord, target: OrderStatus, note?: string): Promise<OrderRecord> {
    const steps = this.path(order.status, target);
    let current = order;
    for (const step of steps) {
      current = await this.tx.run(async (session) => {
        const updated = await this.orders.transition(
          session,
          order._id,
          step,
          step === steps.at(-1) ? note : undefined,
          step === "delivered" ? { deliveredAt: new Date() } : {},
        );
        const payload = { orderId: order._id.toString(), userId: order.userId.toString() };
        if (step === "shipped") await this.outbox.add(session, { type: "OrderShipped", payload });
        if (step === "delivered") {
          await this.outbox.add(session, {
            type: "OrderDelivered",
            payload: { ...payload, productIds: [...new Set(order.items.map((i) => i.productId))] },
          });
        }
        return updated;
      });
      const template = MESSAGE_FOR[step];
      // Skipped steps (shipped → delivered in one update) only get the last message.
      if (template && step === steps.at(-1)) await this.notifier.orderMessage(current, template);
    }
    return current;
  }

  /** Steps from `from` to `to` through the allowed transitions (empty if already there or past it). */
  private path(from: OrderStatus, to: OrderStatus): OrderStatus[] {
    const order: OrderStatus[] = ["paid", "processing", "shipped", "out_for_delivery", "delivered"];
    const i = order.indexOf(from);
    const j = order.indexOf(to);
    if (i < 0 || j <= i) return [];
    if (to === "shipped") return ["shipped"];
    return order.indexOf("shipped") > i ? ["shipped", to] : [to];
  }

  async notifyConfirmed(order: OrderRecord) {
    await this.notifier.orderMessage(order, "order.confirmed");
    await this.notifier.salesAlert(order);
  }
}
