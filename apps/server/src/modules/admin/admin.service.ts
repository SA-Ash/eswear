import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type Model, Types } from "mongoose";
import { ErrorCode, type OrderStatus } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { QueueName } from "../../infra/queue/queue-names";
import { QueueService } from "../../infra/queue/queue.service";
import { CatalogCache } from "../catalog/catalog-cache.service";
import { InventoryItem } from "../catalog/inventory.schema";
import { InventoryService } from "../catalog/inventory.service";
import { Product } from "../catalog/product.schema";
import { catalogPaths, RevalidationService } from "../catalog/revalidation.service";
import { SaleEvent } from "../catalog/sale-event.schema";
import { OrderDoc, type OrderRecord } from "../orders/order.schema";
import { PLACED_STATUSES } from "../orders/orders.service";
import { PaymentDoc } from "../payments/payment.schema";
import { PaymentsService } from "../payments/payments.service";
import { Coupon } from "../pricing/coupon.schema";
import { ReviewDoc } from "../reviews/review.schema";
import { ReviewsService } from "../reviews/reviews.service";
import { User } from "../users/user.schema";
import type { StaffUser } from "./staff.service";

const DAY = 24 * 3600 * 1000;
const isSuper = (s: StaffUser) => s.role === "super_admin";
const notFound = (what: string) =>
  new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, `${what} not found`);
const oid = (id: string, what: string) => {
  if (!Types.ObjectId.isValid(id)) throw notFound(what);
  return new Types.ObjectId(id);
};
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Orders still with us (not yet handed to the courier). */
const TO_SHIP: OrderStatus[] = ["paid", "processing"];
const IN_TRANSIT: OrderStatus[] = ["shipped", "out_for_delivery"];

/**
 * Admin portal reads and actions. Every view takes the staff member: money
 * (order totals, line prices, payments, revenue, spend) is only included for
 * super admins, so an admin's browser never receives it.
 */
@Injectable()
export class AdminService {
  constructor(
    @InjectModel(OrderDoc.name) private readonly orders: Model<OrderDoc>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(InventoryItem.name) private readonly inventory: Model<InventoryItem>,
    @InjectModel(Product.name) private readonly products: Model<Product>,
    @InjectModel(ReviewDoc.name) private readonly reviews: Model<ReviewDoc>,
    @InjectModel(PaymentDoc.name) private readonly payments: Model<PaymentDoc>,
    @InjectModel(SaleEvent.name) private readonly sales: Model<SaleEvent>,
    @InjectModel(Coupon.name) private readonly coupons: Model<Coupon>,
    private readonly inventorySvc: InventoryService,
    private readonly reviewsSvc: ReviewsService,
    private readonly paymentsSvc: PaymentsService,
    private readonly cache: CatalogCache,
    private readonly revalidation: RevalidationService,
    private readonly queues: QueueService,
    private readonly tx: MongoTx,
  ) {}

  // ── Dashboard ──

  async dashboard(by: StaffUser) {
    const now = Date.now();
    const today = new Date(new Date().setHours(0, 0, 0, 0));
    const [ordersToday, toShip, inTransit, stock, reviews7d, customers7d, recent] = await Promise.all([
      this.orders.countDocuments({ status: { $in: PLACED_STATUSES }, placedAt: { $gte: today } }),
      this.orders.countDocuments({ status: { $in: TO_SHIP } }),
      this.orders.countDocuments({ status: { $in: IN_TRANSIT } }),
      this.inventory.find({}, { sku: 1, available: 1, lowStockThreshold: 1 }).lean(),
      this.reviews.countDocuments({ createdAt: { $gte: new Date(now - 7 * DAY) } }),
      this.users.countDocuments({
        createdAt: { $gte: new Date(now - 7 * DAY) },
        deletedAt: { $exists: false },
      }),
      this.orders
        .find({ status: { $in: PLACED_STATUSES } })
        .sort({ placedAt: -1 })
        .limit(6)
        .lean<OrderRecord[]>(),
    ]);
    const base = {
      ordersToday,
      toShip,
      inTransit,
      outOfStock: stock.filter((s) => s.available <= 0).length,
      lowStock: stock.filter((s) => s.available > 0 && s.available <= (s.lowStockThreshold ?? 5)).length,
      reviews7d,
      customers7d,
      recentOrders: recent.map((o) => this.orderSummary(o, by)),
    };
    if (!isSuper(by)) return base;
    const money = await this.revenue(30);
    return { ...base, money };
  }

  /** Super admin: revenue net of refunds, per day for the last `days` days. */
  async revenue(days: number) {
    const from = new Date(new Date().setHours(0, 0, 0, 0) - (days - 1) * DAY);
    const rows = await this.orders.aggregate<{
      _id: string;
      revenue: number;
      refunded: number;
      orders: number;
    }>([
      { $match: { status: { $in: PLACED_STATUSES }, placedAt: { $gte: from } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$placedAt", timezone: "Asia/Kolkata" } },
          revenue: { $sum: "$totals.total" },
          refunded: { $sum: { $ifNull: ["$totals.refunded", 0] } },
          orders: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    const byDay = new Map(rows.map((r) => [r._id, r]));
    const series = Array.from({ length: days }, (_, i) => {
      const d = new Date(from.getTime() + i * DAY).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      const r = byDay.get(d);
      return { date: d, revenuePaise: (r?.revenue ?? 0) - (r?.refunded ?? 0), orders: r?.orders ?? 0 };
    });
    const sum = (n: number) => series.slice(-n).reduce((a, d) => a + d.revenuePaise, 0);
    const orders = series.reduce((a, d) => a + d.orders, 0);
    const refunded = rows.reduce((a, r) => a + r.refunded, 0);
    return {
      todayPaise: sum(1),
      last7Paise: sum(7),
      last30Paise: sum(days),
      orders30: orders,
      avgOrderPaise: orders ? Math.round(sum(days) / orders) : 0,
      refunded30Paise: refunded,
      series,
    };
  }

  // ── Orders ──

  async listOrders(by: StaffUser, q: { status?: string; q?: string; page: number; pageSize: number }) {
    const filter = this.orderFilter(q);
    const [items, total] = await Promise.all([
      this.orders
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .lean<OrderRecord[]>(),
      this.orders.countDocuments(filter),
    ]);
    return { items: items.map((o) => this.orderSummary(o, by)), page: q.page, pageSize: q.pageSize, total };
  }

  /** The Orders page filter (tab + search); also used by the CSV download. */
  orderFilter(q: { status?: string; q?: string }) {
    const filter: Record<string, unknown> = {};
    if (q.status === "to_ship") filter.status = { $in: TO_SHIP };
    else if (q.status === "in_transit") filter.status = { $in: IN_TRANSIT };
    else if (q.status) filter.status = q.status;
    else filter.status = { $nin: ["pending_payment", "expired"] };
    const term = q.q?.trim();
    if (term) {
      const re = new RegExp(escapeRe(term), "i");
      const digits = term.replace(/\D/g, "");
      filter.$or = [
        { number: re },
        { "shippingAddress.name": re },
        ...(digits.length >= 4 ? [{ "contact.phone": new RegExp(escapeRe(digits.slice(-10))) }] : []),
        { "shipment.awb": re },
      ];
    }
    return filter;
  }

  async orderDetail(by: StaffUser, id: string) {
    const o = await this.findOrder(id);
    const detail = {
      ...this.orderSummary(o, by),
      items: o.items.map((l) => ({
        title: l.title,
        detail: l.detail,
        qty: l.qty,
        pieces: l.pairs,
        skus: l.picks.map((p) => p.sku),
        ...(isSuper(by) ? { totalPaise: l.total, mrpPaise: l.mrp } : {}),
      })),
      address: o.shippingAddress,
      contact: o.contact,
      delivery: { method: o.delivery.method, eta: o.delivery.etaLabel },
      shipment: o.shipment ?? null,
      invoiceNumber: o.invoice?.number ?? null,
      timeline: o.timeline.map((t) => ({ status: t.status, at: t.at, note: t.note ?? null })),
      imported: (o.imported ?? []).map((i) => ({
        source: i.source,
        importedAt: i.importedAt,
        fields: i.fields,
      })),
    };
    if (!isSuper(by)) return detail;
    const payments = await this.payments.find({ orderId: o._id }).sort({ createdAt: -1 }).lean();
    return {
      ...detail,
      totals: o.totals,
      coupon: o.coupon ?? null,
      payments: payments.map((p) => ({
        id: p._id.toString(),
        status: p.status,
        method: p.method ?? null,
        display: p.display ?? null,
        amountPaise: p.amountPaise,
        razorpayPaymentId: p.razorpayPaymentId ?? null,
        refunds: p.refunds,
        createdAt: p.createdAt,
      })),
    };
  }

  /** Re-queue the shipment step for a paid order that never got one. */
  async retryShipment(id: string) {
    const o = await this.findOrder(id);
    if (!["paid", "processing"].includes(o.status) || o.shipment?.shipmentId || o.shipment?.awb) {
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "This order already has a shipment");
    }
    await this.queues.add(
      QueueName.ShipmentsCreate,
      "create",
      { orderId: o._id.toString() },
      { jobId: `shipment__${o._id.toString()}__${Date.now()}` },
    );
    return o;
  }

  /** Super admin: refund part or all of an order's captured payment through Razorpay. */
  async refund(id: string, amountPaise: number, reason: string) {
    const o = await this.findOrder(id);
    const payment = await this.payments
      .findOne({ orderId: o._id, status: { $in: ["captured", "partially_refunded"] } })
      .sort({ createdAt: -1 })
      .lean();
    if (!payment)
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "No captured payment to refund");
    await this.paymentsSvc.refund(payment._id, amountPaise, reason);
    return o;
  }

  // ── Customers ──

  async listCustomers(by: StaffUser, q: { q?: string; page: number; pageSize: number }) {
    const filter: Record<string, unknown> = { deletedAt: { $exists: false } };
    const term = q.q?.trim();
    if (term) {
      const re = new RegExp(escapeRe(term), "i");
      const digits = term.replace(/\D/g, "");
      filter.$or = [
        { firstName: re },
        { lastName: re },
        { email: re },
        { "addresses.name": re },
        ...(digits.length >= 4 ? [{ phone: new RegExp(escapeRe(digits.slice(-10))) }] : []),
      ];
    }
    const [users, total] = await Promise.all([
      this.users
        .find(filter, { firstName: 1, lastName: 1, phone: 1, email: 1, createdAt: 1, addresses: 1 })
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .lean(),
      this.users.countDocuments(filter),
    ]);
    const stats = await this.orders.aggregate<{
      _id: Types.ObjectId;
      orders: number;
      spent: number;
      last: Date;
      name: string | null;
    }>([
      { $match: { userId: { $in: users.map((u) => u._id) }, status: { $in: PLACED_STATUSES } } },
      { $sort: { placedAt: -1 } },
      {
        $group: {
          _id: "$userId",
          // Name on the latest order (required at checkout): for profiles without one.
          name: { $first: "$shippingAddress.name" },
          orders: { $sum: 1 },
          spent: { $sum: { $subtract: ["$totals.total", { $ifNull: ["$totals.refunded", 0] }] } },
          last: { $max: "$placedAt" },
        },
      },
    ]);
    const byUser = new Map(stats.map((s) => [s._id.toString(), s]));
    return {
      items: users.map((u) => {
        const s = byUser.get(u._id.toString());
        return {
          id: u._id.toString(),
          name:
            `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() ||
            s?.name?.trim() ||
            (u.addresses ?? []).find((a) => a.isDefault)?.name?.trim() ||
            u.addresses?.[0]?.name?.trim() ||
            "—",
          phone: u.phone ?? null,
          email: u.email ?? null,
          joinedAt: u.createdAt,
          orders: s?.orders ?? 0,
          lastOrderAt: s?.last ?? null,
          ...(isSuper(by) ? { spentPaise: s?.spent ?? 0 } : {}),
        };
      }),
      page: q.page,
      pageSize: q.pageSize,
      total,
    };
  }

  /** One customer: contact details and their latest four orders (admin portal pop-up). */
  async customerDetail(by: StaffUser, id: string) {
    const user = await this.users
      .findOne(
        { _id: oid(id, "Customer"), deletedAt: { $exists: false } },
        { firstName: 1, lastName: 1, phone: 1, email: 1, createdAt: 1, addresses: 1 },
      )
      .lean();
    if (!user) throw notFound("Customer");
    const placed = { userId: user._id, status: { $in: PLACED_STATUSES } };
    const [recent, count] = await Promise.all([
      this.orders
        .find(placed, { number: 1, status: 1, placedAt: 1, items: 1, totals: 1, shippingAddress: 1 })
        .sort({ placedAt: -1 })
        .limit(4)
        .lean(),
      this.orders.countDocuments(placed),
    ]);
    const name =
      `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() ||
      recent[0]?.shippingAddress?.name?.trim() ||
      (user.addresses ?? []).find((a) => a.isDefault)?.name?.trim() ||
      user.addresses?.[0]?.name?.trim() ||
      "—";
    return {
      id: user._id.toString(),
      name,
      phone: user.phone ?? null,
      email: user.email ?? null,
      joinedAt: user.createdAt,
      orders: count,
      recentOrders: recent.map((o) => ({
        id: o._id.toString(),
        number: o.number,
        status: o.status,
        placedAt: o.placedAt ?? null,
        pieces: (o.items ?? []).reduce((n, l) => n + l.qty, 0),
        itemsLabel: (o.items ?? []).map((l) => `${l.qty} × ${l.name}`).join(", "),
        ...(isSuper(by) ? { totalPaise: o.totals?.total ?? 0 } : {}),
      })),
    };
  }

  // ── Inventory ──

  async listInventory() {
    const [rows, products] = await Promise.all([
      this.inventory.find().sort({ sku: 1 }).lean(),
      this.products.find({}, { name: 1, variants: 1, colors: 1 }).lean(),
    ]);
    const label = new Map<string, string>();
    for (const p of products) {
      const colour = new Map((p.colors ?? []).map((c) => [c.id, c.name]));
      for (const v of p.variants ?? []) {
        label.set(v.sku, `${p.name} · ${colour.get(v.color) ?? v.color} · ${v.size}`);
      }
    }
    return {
      items: rows.map((r) => ({
        sku: r.sku,
        label: label.get(r.sku) ?? r.sku,
        onHand: r.onHand,
        reserved: r.reserved,
        available: r.available,
        lowStockThreshold: r.lowStockThreshold ?? 5,
        restockEta: r.restockEta ?? null,
      })),
    };
  }

  async adjustStock(sku: string, delta: number, note: string) {
    if (!(await this.inventory.exists({ sku }))) throw notFound("SKU");
    await this.tx.run((s) => this.inventorySvc.adjust(s, sku, delta, note));
    await this.afterCatalogChange();
  }

  async setRestockEta(sku: string, eta: string | null) {
    if (!(await this.inventory.exists({ sku }))) throw notFound("SKU");
    await this.inventorySvc.setRestockEta(sku, eta ? new Date(`${eta}T12:00:00+05:30`) : null);
    await this.afterCatalogChange();
  }

  // ── Reviews ──

  async listReviews(q: { status?: string; page: number; pageSize: number }) {
    const filter: Record<string, unknown> = q.status ? { status: q.status } : {};
    const [items, total] = await Promise.all([
      this.reviews
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .lean(),
      this.reviews.countDocuments(filter),
    ]);
    return {
      items: items.map((r) => ({
        id: r._id.toString(),
        status: r.status,
        rating: r.rating,
        title: r.title,
        body: r.body,
        author: r.author,
        verified: r.verified,
        bought: r.bought,
        reportCount: r.reportCount ?? 0,
        photos: (r.photos ?? []).length,
        createdAt: r.createdAt,
      })),
      page: q.page,
      pageSize: q.pageSize,
      total,
    };
  }

  async setReviewStatus(id: string, status: "approved" | "rejected", reason?: string) {
    oid(id, "Review");
    if (!(await this.reviews.exists({ _id: id }))) throw notFound("Review");
    if (status === "approved") await this.reviewsSvc.approve(id);
    else await this.reviewsSvc.reject(id, reason || "Hidden by the SWEAR team");
  }

  async deleteReview(id: string) {
    const r = await this.reviews.findByIdAndDelete(oid(id, "Review")).lean();
    if (!r) throw notFound("Review");
    await this.reviewsSvc.recompute(r.productId.toString());
    return r;
  }

  // ── Pricing (super admin) ──

  async getSale() {
    const s = await this.sales.findOne({ name: "Launch sale" }).lean();
    return s
      ? {
          percentOff: s.percentOff,
          amountOffPaise: s.amountOffPaise ?? null,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
          active: s.active,
        }
      : null;
  }

  async updateSale(patch: {
    percentOff?: number;
    amountOffPaise?: number | null;
    endsAt?: string;
    active?: boolean;
  }) {
    const s = await this.sales.findOne({ name: "Launch sale" });
    if (!s) throw notFound("Launch sale");
    if (patch.percentOff !== undefined) s.percentOff = patch.percentOff;
    if (patch.amountOffPaise !== undefined) s.amountOffPaise = patch.amountOffPaise ?? undefined;
    if (patch.endsAt !== undefined) s.endsAt = new Date(`${patch.endsAt}T23:59:59+05:30`);
    if (patch.active !== undefined) s.active = patch.active;
    await s.save();
    await this.afterCatalogChange();
    return this.getSale();
  }

  async listCoupons() {
    const rows = await this.coupons.find().sort({ createdAt: -1 }).lean();
    return {
      items: rows.map((c) => ({
        id: c._id.toString(),
        code: c.code,
        type: c.type,
        value: c.value,
        minOrderPaise: c.minOrderPaise ?? null,
        maxDiscountPaise: c.maxDiscountPaise ?? null,
        firstOrderOnly: c.firstOrderOnly,
        perUserLimit: c.perUserLimit,
        usageLimit: c.usageLimit ?? null,
        usedCount: c.usedCount,
        requiresGrant: c.requiresGrant,
        endsAt: c.endsAt ?? null,
        active: c.active,
        label: c.label ?? null,
      })),
    };
  }

  async createCoupon(input: {
    code: string;
    type: "percent" | "flat";
    value: number;
    minOrderPaise?: number;
    firstOrderOnly: boolean;
    perUserLimit: number;
    usageLimit?: number;
    endsAt?: string;
    label?: string;
  }) {
    const code = input.code.trim().toUpperCase();
    if (await this.coupons.exists({ code })) {
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "That code exists", {
        code: "Already used",
      });
    }
    await this.coupons.create({
      code,
      type: input.type,
      value: input.value,
      minOrderPaise: input.minOrderPaise,
      firstOrderOnly: input.firstOrderOnly,
      perUserLimit: input.perUserLimit,
      usageLimit: input.usageLimit,
      usedCount: 0,
      excludesRefill: false,
      requiresGrant: false,
      endsAt: input.endsAt ? new Date(`${input.endsAt}T23:59:59+05:30`) : undefined,
      active: true,
      label: input.label,
    });
    return code;
  }

  async setCouponActive(id: string, active: boolean) {
    const c = await this.coupons
      .findByIdAndUpdate(oid(id, "Coupon"), { $set: { active } }, { new: true })
      .lean();
    if (!c) throw notFound("Coupon");
    return c.code;
  }

  // ── Helpers ──

  private orderSummary(o: OrderRecord, by: StaffUser) {
    return {
      id: o._id.toString(),
      number: o.number,
      status: o.status,
      placedAt: o.placedAt ?? o.createdAt,
      customer: o.shippingAddress?.name ?? "",
      phone: o.contact.phone,
      city: o.shippingAddress?.city ?? "",
      pieces: o.items.reduce((a, l) => a + l.pairs, 0),
      itemsLabel: o.items.map((l) => `${l.qty > 1 ? `${l.qty} × ` : ""}${l.title}`).join(", "),
      awb: o.shipment?.awb ?? null,
      courier: o.shipment?.courier ?? null,
      ...(isSuper(by)
        ? {
            totalPaise: o.totals.total,
            refundedPaise: o.totals.refunded ?? 0,
            paymentMethod: o.payment.method,
          }
        : {}),
    };
  }

  private async findOrder(id: string) {
    const o = await this.orders.findById(oid(id, "Order")).lean<OrderRecord>();
    if (!o) throw notFound("Order");
    return o;
  }

  /** Stock, sale or price changes: drop the catalog cache and refresh the shop pages. */
  private async afterCatalogChange() {
    await this.cache.invalidate();
    const slugs = (await this.products.find({}, { slug: 1 }).lean()).map((p) => p.slug);
    await this.revalidation.revalidate(catalogPaths(slugs));
  }
}
