import { Inject, Injectable, Logger } from "@nestjs/common";
import type { OrderStatus } from "@eswear/shared";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { OutboxService } from "../../infra/outbox/outbox.service";
import { packageFor } from "../shipping/package";
import { ShippingService } from "../shipping/shipping.service";
import { OrderNotifier } from "./order-notifier";
import type { OrderRecord } from "./order.schema";
import { OrdersService } from "./orders.service";

/** Courier status (Shiprocket text) → order status. Anything else just updates `shipment.status`. */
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
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** `shipments.create` (worker): books the courier and moves the order to `processing`. Idempotent. */
  async createShipment(orderId: string): Promise<void> {
    const order = await this.orders.get(orderId);
    if (!order || order.shipment?.awb || !["paid", "processing"].includes(order.status)) return;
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
      trackingUrl:
        result.awb && this.cfg.SHIPPING_PROVIDER === "shiprocket"
          ? `https://shiprocket.co/tracking/${result.awb}`
          : null,
      status: "BOOKED",
    };
    await this.tx.run(async (session) => {
      if (order.status === "paid") {
        const note = `Shipment booked${result.courierName ? ` with ${result.courierName}` : ""}`;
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
    if (!target) return true;

    const steps = this.path(order.status, target);
    let current = order;
    for (const step of steps) {
      current = await this.tx.run(async (session) => {
        const updated = await this.orders.transition(
          session,
          order._id,
          step,
          undefined,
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
    return true;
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
