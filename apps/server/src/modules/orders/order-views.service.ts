import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { InjectModel } from "@nestjs/mongoose";
import { type Model, Types } from "mongoose";
import {
  ErrorCode,
  type OrderDetail,
  type OrderSummary,
  RETURN_WINDOW_DAYS,
  type ReturnView,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { StorageService } from "../../infra/storage/storage.types";
import { CartService } from "../cart/cart.service";
import { ReturnDoc, type ReturnRecord } from "../returns/return.schema";
import { itemsSummary } from "./order-notifier";
import type { OrderRecord } from "./order.schema";
import { OrdersService } from "./orders.service";

const DAY_MS = 24 * 3600 * 1000;

export function toReturnView(r: ReturnRecord): ReturnView {
  return {
    id: r._id.toString(),
    number: r.number,
    orderId: r.orderId.toString(),
    orderNumber: r.orderNumber,
    status: r.status,
    items: r.items.map(({ lineId, sku, qty, title, refundPaise }) => ({
      lineId,
      sku,
      qty,
      title,
      refundPaise,
    })),
    reason: r.reason,
    comment: r.comment ?? null,
    refund: r.refund
      ? { to: r.refund.to, amount: r.refund.amount, status: r.refund.status, creditNote: r.refund.creditNote }
      : null,
    pickup: r.pickup ? { awb: r.pickup.awb, courier: r.pickup.courier } : null,
    createdAt: r.createdAt.toISOString(),
  };
}

/** Units per (line, SKU) an order contains: a 3-pack of Black M has 3 × qty of that SKU. */
export function unitsOf(order: Pick<OrderRecord, "items">) {
  const units = new Map<string, { lineId: string; sku: string; qty: number }>();
  for (const l of order.items) {
    for (const p of l.picks) {
      const key = `${l.lineId}|${p.sku}`;
      const u = units.get(key) ?? { lineId: l.lineId, sku: p.sku, qty: 0 };
      u.qty += l.qty;
      units.set(key, u);
    }
  }
  return units;
}

/** What's still returnable: delivered within the window, minus earlier (non-rejected) returns. Nothing when returns are off. */
export function returnableOf(order: OrderRecord, returns: ReturnRecord[], now = new Date(), enabled = true) {
  if (!enabled || !order.deliveredAt || !["delivered", "partially_returned"].includes(order.status))
    return { until: null, items: [] };
  const until = new Date(order.deliveredAt.getTime() + RETURN_WINDOW_DAYS * DAY_MS);
  if (now > until) return { until, items: [] };
  const units = unitsOf(order);
  for (const r of returns.filter((x) => x.status !== "rejected")) {
    for (const i of r.items) {
      const u = units.get(`${i.lineId}|${i.sku}`);
      if (u) u.qty -= i.qty;
    }
  }
  return { until, items: [...units.values()].filter((u) => u.qty > 0) };
}

/** Customer order history (06c), detail (04c / 06c), invoice and reorder. */
@Injectable()
export class OrderViewsService {
  constructor(
    private readonly orders: OrdersService,
    @InjectModel(ReturnDoc.name) private readonly returns: Model<ReturnDoc>,
    private readonly storage: StorageService,
    private readonly cart: CartService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async list(
    userId: string,
    type: "all" | "refill" | "one_time" | "returns",
    page: number,
    pageSize: number,
  ) {
    let filter: Record<string, unknown> = {};
    if (type === "refill" || type === "one_time") filter = { type };
    if (type === "returns") {
      const ids = await this.returns.distinct("orderId", { userId: new Types.ObjectId(userId) });
      filter = { _id: { $in: ids } };
    }
    const { items, total } = await this.orders.listForUser(userId, filter, page, pageSize);
    return { items: items.map(toSummary), page, pageSize, total };
  }

  async detail(userId: string, orderId: string): Promise<OrderDetail> {
    const order = await this.orders.getForUser(userId, orderId);
    const returns = await this.returns
      .find({ orderId: order._id })
      .sort({ createdAt: -1 })
      .lean<ReturnRecord[]>();
    const returnable = returnableOf(order, returns, new Date(), this.cfg.RETURNS_ENABLED);
    return {
      ...toSummary(order),
      items: order.items.map(({ refillFrequencyMonths: _f, ...l }) => l),
      totals: {
        mrp: order.totals.mrp,
        saleOff: order.totals.saleOff,
        planOff: order.totals.planOff,
        couponOff: order.totals.couponOff,
        delivery: order.totals.delivery,
        codFee: order.totals.codFee,
        storeCredit: order.totals.storeCredit,
        total: order.totals.total,
        refunded: order.totals.refunded ?? 0,
      },
      coupon: order.coupon ?? null,
      delivery: {
        method: order.delivery.method,
        etaFrom: order.delivery.etaFrom,
        etaTo: order.delivery.etaTo,
        etaLabel: order.delivery.etaLabel,
      },
      shippingAddress: order.shippingAddress,
      contact: order.contact,
      payment: { method: order.payment.method, status: order.payment.status, display: order.payment.display },
      shipment: order.shipment
        ? {
            awb: order.shipment.awb,
            courier: order.shipment.courier,
            trackingUrl: order.shipment.trackingUrl,
            status: order.shipment.status,
          }
        : null,
      invoice: order.invoice ? { number: order.invoice.number } : null,
      timeline: order.timeline.map((e) => ({
        status: e.status,
        at: new Date(e.at).toISOString(),
        note: e.note ?? null,
      })),
      returns: returns.map(toReturnView),
      returnableUntil: returnable.until?.toISOString().slice(0, 10) ?? null,
      returnable: returnable.items,
    };
  }

  /** Short-lived link to the GST invoice PDF. */
  async invoiceUrl(userId: string, orderId: string): Promise<{ url: string; number: string }> {
    const order = await this.orders.getForUser(userId, orderId);
    if (!order.invoice) {
      throw new AppException(
        ErrorCode.NOT_FOUND,
        HttpStatus.NOT_FOUND,
        "The invoice isn't ready yet. Try again in a minute.",
      );
    }
    return { url: await this.storage.signedGetUrl(order.invoice.key, 10 * 60), number: order.invoice.number };
  }

  /** Adds the order's items back to the cart at today's prices; unavailable ones are skipped. */
  async reorder(userId: string, orderId: string) {
    const order = await this.orders.getForUser(userId, orderId);
    const added: string[] = [];
    const skipped: { lineId: string; reason: string }[] = [];
    for (const l of order.items) {
      try {
        await this.cart.addItem(userId, {
          purchaseType: l.purchaseType,
          picks: l.picks.map((p) => p.sku),
          qty: l.qty,
          ...(l.purchaseType === "refill" && l.refillFrequencyMonths
            ? { refillFrequencyMonths: l.refillFrequencyMonths as 2 | 3 | 4 | 6 }
            : {}),
        });
        added.push(l.lineId);
      } catch (err) {
        if (!(err instanceof AppException)) throw err;
        skipped.push({ lineId: l.lineId, reason: err.message });
      }
    }
    return { added, skipped, cart: await this.cart.get(userId) };
  }
}

function toSummary(o: OrderRecord): OrderSummary {
  const first = o.items[0];
  return {
    id: o._id.toString(),
    number: o.number,
    type: o.type,
    status: o.status,
    placedAt: o.placedAt?.toISOString() ?? null,
    total: o.totals.total,
    itemCount: o.items.reduce((n, l) => n + l.qty * l.pairs, 0),
    summary: first ? `${itemsSummary(o)}${first.detail ? ` · ${first.detail}` : ""}` : "",
    firstItem: first ? { slug: first.slug, color: first.picks[0]?.color ?? "" } : null,
  };
}
