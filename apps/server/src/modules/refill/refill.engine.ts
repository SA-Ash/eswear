import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { Types } from "mongoose";
import { ErrorCode, formatINR, paise, type RefillPlanView } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { AlertsService } from "../../infra/observability/alerts.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { CLOCK, type Clock } from "../../infra/clock/clock";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { OutboxService } from "../../infra/outbox/outbox.service";
import { CatalogService } from "../catalog/catalog.service";
import { InventoryService } from "../catalog/inventory.service";
import { NotificationsService } from "../notifications/notifications.service";
import { CheckoutService, stockLines } from "../orders/checkout.service";
import type { OrderLine, OrderRecord } from "../orders/order.schema";
import { OrdersService } from "../orders/orders.service";
import { PaymentsService } from "../payments/payments.service";
import { UsersService } from "../users/users.service";
import { addMonths, boxDates, istDate } from "./refill-dates";
import type { RefillBoxRecord, RefillPair, RefillPlanRecord } from "./refill.schema";
import { RefillService } from "./refill.service";

/** First try plus three retries, a day apart (architecture §7.4: 3 retries over 72 h). */
export const MAX_CHARGE_ATTEMPTS = 4;
const RETRY_AFTER_MS = 24 * 3600 * 1000;
const REMINDER_DAYS = 5;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDay = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/**
 * The Refill worker (T16): keeps boxes scheduled, locks them, charges the
 * mandate, turns them into orders (fulfilled like any paid order) and follows
 * them to delivery. Every step is idempotent and safe to re-run.
 */
@Injectable()
export class RefillEngine {
  private readonly logger = new Logger(RefillEngine.name);
  /** Failed attempts during the current `charge()` run (for the ops alert). */
  private runFailures = 0;

  constructor(
    private readonly refill: RefillService,
    private readonly orders: OrdersService,
    private readonly checkout: CheckoutService,
    private readonly payments: PaymentsService,
    private readonly inventory: InventoryService,
    private readonly catalog: CatalogService,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    private readonly tx: MongoTx,
    private readonly outbox: OutboxService,
    private readonly alerts: AlertsService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** `refill.generate`: every open plan keeps its next 3 boxes. */
  async generate(): Promise<void> {
    const plans = await this.refill.plans
      .find({ status: { $in: ["active", "paused"] } }, { _id: 1 })
      .lean<RefillPlanRecord[]>();
    for (const p of plans) await this.refill.ensureUpcoming(null, p._id);
  }

  /** `refill.lock` (02:00 IST): boxes past their lock date take a snapshot of the plan's pairs. */
  async lock(): Promise<number> {
    const due = await this.refill.boxes
      .find({ status: "scheduled", locksAt: { $lte: this.clock.now() } })
      .lean<RefillBoxRecord[]>();
    let locked = 0;
    for (const box of due) {
      const plan = await this.refill.plans.findById(box.planId).lean<RefillPlanRecord>();
      if (plan?.status !== "active") continue; // paused / payment-failed plans wait
      await this.refill.transitionBox(null, box._id, "locked", { items: plan.items });
      locked++;
    }
    await this.recomputeCommitted();
    return locked;
  }

  /** `refill.charge` (06:00 IST): locked boxes due today (or due a retry) are charged. */
  async charge(): Promise<number> {
    const now = this.clock.now();
    const due = await this.refill.boxes
      .find({
        status: "locked",
        scheduledFor: { $lte: now },
        $or: [{ nextChargeAt: { $exists: false } }, { nextChargeAt: { $lte: now } }],
      })
      .lean<RefillBoxRecord[]>();
    let charged = 0;
    this.runFailures = 0;
    for (const box of due) {
      const plan = await this.refill.plans.findById(box.planId).lean<RefillPlanRecord>();
      if (plan?.status !== "active") continue;
      try {
        await this.chargeBox(plan, box);
        charged++;
      } catch (err) {
        this.runFailures++;
        this.logger.error({ err, boxId: box._id.toString() }, "Refill charge crashed");
      }
    }
    if (this.runFailures >= this.cfg.ALERT_REFILL_CHARGE_FAILURES) {
      await this.alerts.alert({
        key: "refill.charge_run",
        severity: "critical",
        title: "Many Refill charges failed today",
        detail: `${this.runFailures} of ${due.length} due Refill boxes failed to charge in this run. Check the payment provider and docs/runbooks/stuck-refill-box.md.`,
        context: { failures: this.runFailures, due: due.length },
      });
    }
    return charged;
  }

  /** `refill.reminder` (09:00 IST): once per box, 5 days before it ships. */
  async remind(): Promise<number> {
    const now = this.clock.now();
    const soon = new Date(now.getTime() + REMINDER_DAYS * 24 * 3600 * 1000);
    const boxes = await this.refill.boxes
      .find({
        status: { $in: ["scheduled", "locked"] },
        scheduledFor: { $gt: now, $lte: soon },
        reminderSentAt: { $exists: false },
      })
      .lean<RefillBoxRecord[]>();
    let sent = 0;
    for (const box of boxes) {
      const plan = await this.refill.plans.findById(box.planId).lean<RefillPlanRecord>();
      if (plan?.status !== "active") continue;
      // Claim first so a re-run never sends twice.
      const claimed = await this.refill.boxes.updateOne(
        { _id: box._id, reminderSentAt: { $exists: false } },
        { $set: { reminderSentAt: now } },
      );
      if (!claimed.modifiedCount) continue;
      await this.message(plan, box, "refill.reminder", "/account/refill/edit");
      sent++;
    }
    return sent;
  }

  /**
   * POST /me/refill/ship-now: charges the next box today and restarts the
   * cycle from today. Not while a box is already on its way.
   */
  async shipNow(userId: string): Promise<RefillPlanView> {
    const plan = await this.refill.livePlan(userId, true);
    if (plan.status !== "active")
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "Resume your plan first");
    const inTransit = await this.refill.boxes.exists({
      planId: plan._id,
      status: { $in: ["charging", "charged", "shipped"] },
    });
    if (inTransit) {
      throw new AppException(
        ErrorCode.REFILL_SHIPMENT_IN_PROGRESS,
        HttpStatus.CONFLICT,
        "A box is already on its way. Ship now opens again once it's delivered.",
      );
    }
    const next = await this.refill.boxes
      .findOne({ planId: plan._id, status: { $in: ["scheduled", "locked"] } })
      .sort({ scheduledFor: 1 })
      .lean<RefillBoxRecord>();
    if (!next) throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "No upcoming box to ship");
    const today = istDate(this.clock.now());
    const now = this.clock.now();
    await this.tx.run(async (session) => {
      const set = { scheduledFor: now, locksAt: now };
      if (next.status === "scheduled")
        await this.refill.transitionBox(session, next._id, "locked", { ...set, items: plan.items });
      else await this.refill.boxes.updateOne({ _id: next._id }, { $set: set }, { session });
      // The cycle restarts from today.
      const later = await this.refill.boxes
        .find({ planId: plan._id, status: { $in: ["scheduled", "skipped"] }, _id: { $ne: next._id } })
        .sort({ scheduledFor: 1 })
        .session(session)
        .lean<RefillBoxRecord[]>();
      let k = 1;
      for (const b of later) {
        await this.refill.boxes.updateOne(
          { _id: b._id },
          { $set: boxDates(addMonths(today, plan.frequencyMonths * k++)) },
          { session },
        );
      }
    });
    const box = (await this.refill.boxes.findById(next._id).lean<RefillBoxRecord>())!;
    await this.chargeBox(plan, box);
    return this.refill.view(userId);
  }

  /**
   * Creates the box's order (stock reserved), charges the mandate, and either
   * completes it (captured), waits for the webhook (pending) or records a failure.
   */
  async chargeBox(plan: RefillPlanRecord, box: RefillBoxRecord): Promise<void> {
    const mandate = await this.refill.activeMandate(plan);
    const user = await this.users.findById(plan.userId.toString());
    const items = box.items?.length ? box.items : plan.items;
    let order: OrderRecord;
    try {
      order = await this.tx.run(async (session) => {
        await this.refill.transitionBox(
          session,
          box._id,
          "charging",
          { chargeAttempts: (box.chargeAttempts ?? 0) + 1 },
          { nextChargeAt: 1 },
        );
        // Units set aside for this box go back first, then the order holds them like any checkout.
        for (const [sku, n] of countPairs(items))
          await this.inventory.commitRefill(session, sku, -Math.min(n, await this.committed(sku)));
        const quote = await this.refill.quoteItems(items, plan.userId.toString());
        const created = await this.orders.createPending(session, {
          userId: plan.userId.toString(),
          idempotencyKey: `refill-${box._id.toString()}-${(box.chargeAttempts ?? 0) + 1}`,
          type: "refill",
          refillPlanId: plan._id,
          refillBoxId: box._id,
          items: quote.lines.map((l, i) => toLine(l, i, plan.frequencyMonths)),
          totals: {
            mrp: quote.totals.mrp,
            saleOff: quote.totals.saleOff,
            planOff: quote.totals.refillOff + quote.totals.pack3Off,
            couponOff: quote.totals.couponOff,
            delivery: quote.totals.delivery,
            codFee: 0,
            storeCredit: 0,
            total: quote.totals.total,
            gst: quote.totals.gst,
            refunded: 0,
          },
          delivery: { method: "standard", etaFrom: null, etaTo: null, etaLabel: null },
          shippingAddress: {
            name: plan.shippingAddress.name,
            phone: plan.shippingAddress.phone,
            line1: plan.shippingAddress.line1,
            line2: plan.shippingAddress.line2,
            city: plan.shippingAddress.city,
            state: plan.shippingAddress.state,
            pin: plan.shippingAddress.pin,
          },
          contact: { email: user?.email ?? null, phone: user?.phone ?? plan.shippingAddress.phone },
          payment: {
            method: mandate?.type === "upi_autopay" ? "upi" : "card",
            status: "created",
            display: mandate?.display ?? "Saved payment method",
          },
        });
        await this.inventory.reserve(session, created._id.toString(), stockLines(created.items));
        await this.refill.boxes.updateOne({ _id: box._id }, { $set: { orderId: created._id } }, { session });
        return created;
      });
    } catch (err) {
      if (err instanceof AppException && err.code === ErrorCode.OUT_OF_STOCK) {
        await this.failAttempt(plan, box._id, "Some pairs are out of stock", null);
        return;
      }
      throw err;
    }

    if (!mandate || !user?.razorpayCustomerId) {
      await this.failAttempt(plan, box._id, "No payment method on the plan", order);
      return;
    }
    const charge = await this.payments.chargeRecurring({
      orderId: order._id,
      orderNumber: order.number,
      userId: plan.userId.toString(),
      planId: plan._id.toString(),
      customerId: mandate.razorpayCustomerId,
      tokenId: mandate.razorpayTokenId,
      amountPaise: order.totals.total,
      email: user.email ?? null,
      contact: user.phone ?? plan.shippingAddress.phone,
      display: mandate.display,
    });
    await this.orders.update(null, order._id, { "payment.razorpayOrderId": charge.razorpayOrderId });
    if (charge.status === "captured") {
      await this.checkout.completePayment({
        id: charge.paymentId!,
        order_id: charge.razorpayOrderId,
        amount: order.totals.total,
        method: mandate.type === "upi_autopay" ? "upi" : "card",
      });
    } else if (charge.status === "failed") {
      await this.failAttempt(plan, box._id, charge.error ?? "Charge declined", order);
    }
    // "pending": the payment.captured / payment.failed webhook finishes it.
  }

  /** payment.failed for a box's order (webhook), or a declined / impossible charge. */
  async onChargeFailed(orderId: string, reason: string): Promise<void> {
    const order = await this.orders.get(orderId);
    if (!order?.refillBoxId || order.status !== "pending_payment") return;
    const plan = await this.refill.plans.findById(order.refillPlanId).lean<RefillPlanRecord>();
    if (plan) await this.failAttempt(plan, order.refillBoxId, reason, order);
  }

  /** Box charged: OrderPaid for a box's order. */
  async onOrderPaid(orderId: string): Promise<void> {
    const order = await this.orders.get(orderId);
    if (!order?.refillBoxId) return;
    await this.refill.transitionBox(
      null,
      order.refillBoxId,
      "charged",
      { orderId: order._id },
      { nextChargeAt: 1, lastChargeError: 1 },
    );
    const plan = await this.refill.plans.findById(order.refillPlanId).lean<RefillPlanRecord>();
    if (plan) await this.refill.ensureUpcoming(null, plan._id);
  }

  /** Box status follows its order; delivery updates the plan's stats. */
  async onOrderShipped(orderId: string): Promise<void> {
    const box = await this.refill.boxes
      .findOne({ orderId: new Types.ObjectId(orderId) })
      .lean<RefillBoxRecord>();
    if (box?.status === "charged") await this.refill.transitionBox(null, box._id, "shipped");
  }

  async onOrderDelivered(orderId: string): Promise<void> {
    const box = await this.refill.boxes
      .findOne({ orderId: new Types.ObjectId(orderId) })
      .lean<RefillBoxRecord>();
    if (!box || box.status === "delivered") return;
    const order = await this.orders.get(orderId);
    await this.tx.run(async (session) => {
      await this.refill.transitionBox(session, box._id, "delivered");
      const saved = order ? order.totals.saleOff + order.totals.planOff + order.totals.couponOff : 0;
      await this.refill.plans.updateOne(
        { _id: box.planId },
        { $inc: { "stats.boxesDelivered": 1, "stats.savedPaise": saved } },
        { session },
      );
    });
  }

  /**
   * `committedRefill` per SKU = units in locked boxes (the next wave).
   * Re-set from scratch each time, so it's safe after a crash.
   */
  async recomputeCommitted(): Promise<void> {
    const locked = await this.refill.boxes.find({ status: "locked" }, { items: 1 }).lean<RefillBoxRecord[]>();
    const want = new Map<string, number>();
    for (const b of locked)
      for (const [sku, n] of countPairs(b.items ?? [])) want.set(sku, (want.get(sku) ?? 0) + n);
    const rows = await this.inventory.committedRows([...want.keys()]);
    for (const row of rows) {
      const diff = (want.get(row.sku) ?? 0) - (row.committedRefill ?? 0);
      if (diff !== 0) await this.tx.run((session) => this.inventory.commitRefill(session, row.sku, diff));
    }
  }

  private async committed(sku: string): Promise<number> {
    return (await this.inventory.committedRows([sku])).find((r) => r.sku === sku)?.committedRefill ?? 0;
  }

  /** A failed attempt: the order is cancelled; retry tomorrow, or give up and pause the plan for payment. */
  private async failAttempt(
    plan: RefillPlanRecord,
    boxId: Types.ObjectId,
    reason: string,
    order: OrderRecord | null,
  ): Promise<void> {
    const box = (await this.refill.boxes.findById(boxId).lean<RefillBoxRecord>())!;
    this.runFailures++;
    const attempts = box.chargeAttempts ?? 0;
    const giveUp = attempts >= MAX_CHARGE_ATTEMPTS;
    await this.tx.run(async (session) => {
      if (order) {
        await this.inventory.release(session, order._id.toString());
        await this.orders.transition(session, order._id, "cancelled", `Refill charge failed: ${reason}`);
      }
      if (box.status === "charging") {
        await this.refill.transitionBox(
          session,
          box._id,
          giveUp ? "failed" : "locked",
          {
            lastChargeError: reason,
            ...(giveUp ? {} : { nextChargeAt: new Date(this.clock.now().getTime() + RETRY_AFTER_MS) }),
          },
          { orderId: 1 },
        );
      }
      if (giveUp) {
        await this.refill.plans.updateOne(
          { _id: plan._id },
          { $set: { status: "payment_failed" } },
          { session },
        );
        await this.outbox.add(session, {
          type: "RefillPaymentFailed",
          payload: { planId: plan._id.toString(), boxId: box._id.toString(), userId: plan.userId.toString() },
        });
      }
    });
    if (giveUp) await this.message(plan, box, "refill.payment_failed", "/account/refill");
  }

  private async message(
    plan: RefillPlanRecord,
    box: RefillBoxRecord,
    template: "refill.reminder" | "refill.payment_failed",
    path: string,
  ) {
    const user = await this.users.findById(plan.userId.toString());
    const items = box.items?.length ? box.items : plan.items;
    const quote = await this.refill.quoteItems(items, plan.userId.toString());
    const variants = await this.catalog.getVariants([...new Set(items.map((p) => p.sku))]);
    const names = [...new Set(items.map((p) => variants.get(p.sku)?.name ?? "pair"))].join(", ");
    const colours = [...new Set(items.map((p) => variants.get(p.sku)?.colorName ?? ""))]
      .filter(Boolean)
      .join(", ");
    const email = user?.email;
    const phone = user?.phone ?? plan.shippingAddress.phone;
    const channels: ("email" | "sms")[] = [];
    if (email) channels.push("email");
    if (this.cfg.SMS_PROVIDER !== "msg91" || this.cfg.MSG91_TEMPLATE_IDS[template]) channels.push("sms");
    await this.notifications.send({
      userId: plan.userId.toString(),
      to: { email: email ?? undefined, phone },
      template,
      channels,
      data: {
        firstName: user?.firstName ?? "",
        shipDate: shortDay(istDate(box.scheduledFor)),
        boxSummary: `${items.length} × ${names}${colours ? ` · ${colours}` : ""}`,
        total: formatINR(paise(quote.totals.total)),
        url: `${this.cfg.WEB_URL.replace(/\/$/, "")}${path}`,
      },
      critical: template === "refill.payment_failed",
    });
  }
}

function countPairs(items: RefillPair[]) {
  const m = new Map<string, number>();
  for (const p of items) m.set(p.sku, (m.get(p.sku) ?? 0) + 1);
  return m;
}

function toLine(l: import("@eswear/shared").QuoteLine, i: number, frequency: number): OrderLine {
  return {
    lineId: `L${i + 1}`,
    productId: l.productId,
    slug: l.slug,
    name: l.title,
    title: l.title,
    detail: l.detail,
    purchaseType: l.purchaseType,
    refillFrequencyMonths: frequency,
    qty: l.qty,
    pairs: l.pairs,
    picks: l.picks,
    mrp: l.mrp,
    saleOff: l.saleOff,
    planOff: l.planOff,
    couponOff: l.couponOff,
    total: l.total,
    gst: l.gst,
  };
}
