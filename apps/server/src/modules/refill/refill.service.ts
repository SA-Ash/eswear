import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type ClientSession, type Model, Types } from "mongoose";
import {
  ErrorCode,
  MAX_DELAY_WEEKS,
  type PaymentSession,
  type Quote,
  type RefillBoxStatus,
  type RefillBoxView,
  type RefillPlanView,
  REFILL_MAX_PAIRS,
  REFILL_UPCOMING_BOXES,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { CLOCK, type Clock } from "../../infra/clock/clock";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { OutboxService } from "../../infra/outbox/outbox.service";
import { CatalogService, type VariantInfo } from "../catalog/catalog.service";
import type { OrderRecord } from "../orders/order.schema";
import { OrdersService } from "../orders/orders.service";
import { PaymentsService, type RazorpayPaymentEntity } from "../payments/payments.service";
import { PricingService } from "../pricing/pricing.service";
import { AddressesService } from "../users/addresses.service";
import { UsersService } from "../users/users.service";
import { addDays, addMonths, boxDates, istDate } from "./refill-dates";
import {
  MandateDoc,
  type MandateRecord,
  type PlanAddress,
  RefillBoxDoc,
  type RefillBoxRecord,
  type RefillPair,
  RefillPlanDoc,
  type RefillPlanRecord,
} from "./refill.schema";

/** Allowed box moves (anything else is a bug). */
export const BOX_TRANSITIONS: Record<RefillBoxStatus, RefillBoxStatus[]> = {
  scheduled: ["locked", "skipped", "cancelled"],
  skipped: ["scheduled", "cancelled"],
  locked: ["charging", "cancelled"],
  // A failed attempt goes back to `locked` until the retries run out (T16).
  charging: ["charged", "locked", "failed"],
  charged: ["shipped", "delivered", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  failed: ["cancelled"],
  cancelled: [],
};

const UPCOMING: RefillBoxStatus[] = ["scheduled", "locked", "charging"];
const PAST: RefillBoxStatus[] = ["charged", "shipped", "delivered", "failed"];

/**
 * Refill plans (T15). The plan's `items` are the template for future boxes;
 * boxes change state only through `transitionBox`.
 */
@Injectable()
export class RefillService {
  private readonly logger = new Logger(RefillService.name);

  constructor(
    @InjectModel(RefillPlanDoc.name) readonly plans: Model<RefillPlanDoc>,
    @InjectModel(RefillBoxDoc.name) readonly boxes: Model<RefillBoxDoc>,
    @InjectModel(MandateDoc.name) readonly mandates: Model<MandateDoc>,
    private readonly catalog: CatalogService,
    private readonly pricing: PricingService,
    private readonly addresses: AddressesService,
    private readonly users: UsersService,
    private readonly payments: PaymentsService,
    private readonly orders: OrdersService,
    private readonly tx: MongoTx,
    private readonly outbox: OutboxService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // ── Creation (OrderPaid for an order with Refill lines) ──

  /** Creates (or extends) the user's plan from a paid checkout order. Idempotent per order. */
  async createFromOrder(orderId: string): Promise<RefillPlanRecord | null> {
    const order = await this.orders.get(orderId);
    const refillLines = order?.items.filter((l) => l.purchaseType === "refill") ?? [];
    if (!order || !refillLines.length || order.refillBoxId) return null;
    if (await this.boxes.exists({ orderId: order._id }))
      return this.plans.findOne({ firstOrderId: order._id }).lean<RefillPlanRecord>();

    const pairs: RefillPair[] = refillLines.flatMap((l) =>
      Array.from({ length: l.qty }, () => l.picks.map((p) => ({ sku: p.sku }))).flat(),
    );
    const frequency = (refillLines[0]!.refillFrequencyMonths ?? 4) as 2 | 3 | 4 | 6;
    const payment = await this.payments.findForOrder(order._id);
    const user = await this.users.findById(order.userId.toString());
    const userId = order.userId;

    return this.tx.run(async (session) => {
      let plan = await this.plans
        .findOne({ userId, status: { $ne: "cancelled" } })
        .session(session)
        .lean<RefillPlanRecord>();
      if (plan) {
        // Already on a plan: the new pairs join it (up to the box limit).
        const items = [...plan.items, ...pairs].slice(0, REFILL_MAX_PAIRS);
        await this.plans.updateOne({ _id: plan._id }, { $set: { items } }, { session });
        plan = { ...plan, items };
      } else {
        const [created] = await this.plans.create(
          [
            {
              userId,
              status: "active",
              frequencyMonths: frequency,
              items: pairs.slice(0, REFILL_MAX_PAIRS),
              shippingAddress: { addressId: null, ...order.shippingAddress },
              firstOrderId: order._id,
              memberSince: order.placedAt ?? this.clock.now(),
            },
          ],
          { session },
        );
        plan = created!.toObject() as RefillPlanRecord;
      }
      // This order is the plan's first (or an extra) box: it follows the order from here.
      const { scheduledFor, locksAt } = boxDates(istDate(order.placedAt ?? this.clock.now()));
      await this.boxes.create(
        [
          {
            planId: plan._id,
            userId,
            scheduledFor,
            locksAt,
            status: "charged",
            items: pairs,
            orderId: order._id,
            chargeAttempts: 1,
          },
        ],
        { session },
      );
      if (payment?.razorpayTokenId && user?.razorpayCustomerId) {
        await this.replaceMandate(session, plan, {
          type: order.payment.method === "upi" ? "upi_autopay" : "card_emandate",
          razorpayCustomerId: user.razorpayCustomerId,
          razorpayTokenId: payment.razorpayTokenId,
          display: order.payment.display,
        });
      }
      await this.ensureUpcoming(session, plan._id);
      await this.outbox.add(session, {
        type: "RefillPlanCreated",
        payload: { planId: plan._id.toString(), userId: userId.toString() },
      });
      return plan;
    });
  }

  // ── Customer API ──

  async view(userId: string): Promise<RefillPlanView> {
    const plan = await this.livePlan(userId);
    const boxes = await this.boxes
      .find({ planId: plan._id, status: { $ne: "cancelled" } })
      .sort({ scheduledFor: 1 })
      .lean<RefillBoxRecord[]>();
    const mandate = plan.mandateId
      ? await this.mandates.findById(plan.mandateId).lean<MandateRecord>()
      : null;
    const skus = [...new Set([...plan.items, ...boxes.flatMap((b) => b.items ?? [])].map((p) => p.sku))];
    const variants = await this.catalog.getVariants(skus);
    const boxQuote = await this.quoteItems(plan.items);
    const orderNumbers = new Map<string, string>();
    for (const b of boxes.filter((x) => x.orderId)) {
      const o = await this.orders.get(b.orderId!);
      if (o) orderNumbers.set(b.orderId!.toString(), o.number);
    }
    const now = this.clock.now();
    const toView = (b: RefillBoxRecord): RefillBoxView => ({
      id: b._id.toString(),
      status: b.status,
      scheduledFor: istDate(b.scheduledFor),
      locksAt: istDate(b.locksAt),
      editable: b.status === "scheduled" && b.locksAt > now && plan.status !== "cancelled",
      skipReason: b.skipReason ?? null,
      delayedFrom: b.delayedFrom ? istDate(b.delayedFrom) : null,
      orderId: b.orderId?.toString() ?? null,
      orderNumber: b.orderId ? (orderNumbers.get(b.orderId.toString()) ?? null) : null,
      items: (b.items?.length ? b.items : plan.items).map((p) => pairView(p, variants)),
      // Snapshotted boxes were priced on their order; the rest at today's price.
      total: b.items?.length ? null : boxQuote.totals.total,
    });
    const upcoming = boxes.filter(
      (b) => UPCOMING.includes(b.status) || (b.status === "skipped" && b.scheduledFor > now),
    );
    const next = upcoming.find((b) => b.status !== "skipped") ?? null;
    return {
      id: plan._id.toString(),
      status: plan.status,
      frequencyMonths: plan.frequencyMonths,
      items: plan.items.map((p) => pairView(p, variants)),
      memberSince: plan.memberSince.toISOString(),
      pausedUntil: plan.pausedUntil ? istDate(plan.pausedUntil) : null,
      cancelledAt: plan.cancelledAt?.toISOString() ?? null,
      shippingAddress: plan.shippingAddress,
      payment: mandate ? { display: mandate.display, status: mandate.status } : null,
      stats: plan.stats ?? { boxesDelivered: 0, savedPaise: 0 },
      boxQuote,
      nextBox: next ? toView(next) : null,
      upcoming: upcoming.map(toView),
      past: boxes
        .filter((b) => PAST.includes(b.status) || (b.status === "skipped" && b.scheduledFor <= now))
        .reverse()
        .map(toView),
    };
  }

  /** PUT /me/refill/next-box: the pairs for the next box and every box after it. Refused once the next box locks. */
  async editNextBox(userId: string, skus: string[]): Promise<RefillPlanView> {
    const plan = await this.livePlan(userId, true);
    const next = await this.nextBox(plan._id);
    if (next && next.locksAt <= this.clock.now()) {
      throw new AppException(
        ErrorCode.REFILL_BOX_LOCKED,
        HttpStatus.CONFLICT,
        `Your next box locked on ${istDate(next.locksAt)}. It can't be changed now; edit the box after it.`,
      );
    }
    const variants = await this.catalog.getVariants(skus);
    for (const sku of skus) {
      const v = variants.get(sku);
      if (!v || !v.active || !v.sellsInPacks) {
        throw new AppException(
          ErrorCode.VARIANT_UNAVAILABLE,
          HttpStatus.BAD_REQUEST,
          `${sku} isn't available on the Refill Plan`,
          { pairs: sku },
        );
      }
    }
    await this.plans.updateOne({ _id: plan._id }, { $set: { items: skus.map((sku) => ({ sku })) } });
    return this.view(userId);
  }

  /** Re-dates every future box from the last one that's past editing. */
  async setFrequency(userId: string, months: 2 | 3 | 4 | 6): Promise<RefillPlanView> {
    const plan = await this.livePlan(userId, true);
    await this.tx.run(async (session) => {
      await this.plans.updateOne({ _id: plan._id }, { $set: { frequencyMonths: months } }, { session });
      const all = await this.boxes
        .find({ planId: plan._id, status: { $ne: "cancelled" } })
        .sort({ scheduledFor: 1 })
        .session(session)
        .lean<RefillBoxRecord[]>();
      const fixed = all.filter((b) => !["scheduled", "skipped"].includes(b.status));
      const anchor = fixed.at(-1)?.scheduledFor ?? plan.memberSince;
      const movable = all.filter(
        (b) => ["scheduled", "skipped"].includes(b.status) && b.scheduledFor > anchor,
      );
      let k = 1;
      for (const b of movable) {
        const dates = boxDates(addMonths(istDate(anchor), months * k++));
        await this.boxes.updateOne({ _id: b._id }, { $set: dates, $unset: { delayedFrom: 1 } }, { session });
      }
      await this.ensureUpcoming(session, plan._id);
    });
    return this.view(userId);
  }

  async skip(userId: string, boxId: string, reason: string): Promise<RefillPlanView> {
    const { plan, box } = await this.editableBox(userId, boxId);
    await this.tx.run(async (session) => {
      await this.transitionBox(session, box._id, "skipped", { skipReason: reason });
      await this.ensureUpcoming(session, plan._id);
    });
    return this.view(userId);
  }

  /** Brings a skipped box back while it's still before its lock date. */
  async undo(userId: string, boxId: string): Promise<RefillPlanView> {
    const plan = await this.livePlan(userId, true);
    const box = await this.boxes.findOne({ _id: oid(boxId), planId: plan._id }).lean<RefillBoxRecord>();
    if (!box) throw boxNotFound();
    if (box.status !== "skipped" || box.locksAt <= this.clock.now()) {
      throw new AppException(
        ErrorCode.REFILL_BOX_LOCKED,
        HttpStatus.CONFLICT,
        "This box can't be brought back any more",
      );
    }
    await this.tx.run(async (session) => {
      await this.transitionBox(session, box._id, "scheduled", {}, { skipReason: 1 });
      // Keep exactly REFILL_UPCOMING_BOXES ahead: drop the newest scheduled one.
      const upcoming = await this.boxes
        .find({ planId: plan._id, status: "scheduled" })
        .sort({ scheduledFor: -1 })
        .session(session)
        .lean<RefillBoxRecord[]>();
      if (upcoming.length > REFILL_UPCOMING_BOXES)
        await this.transitionBox(session, upcoming[0]!._id, "cancelled");
    });
    return this.view(userId);
  }

  /** Pushes a box (and the ones after it) back by whole weeks; at most 8 weeks from its original date. */
  async delay(userId: string, boxId: string, weeks: number): Promise<RefillPlanView> {
    const { plan, box } = await this.editableBox(userId, boxId);
    const original = box.delayedFrom ?? box.scheduledFor;
    const newDate = addDays(istDate(box.scheduledFor), weeks * 7);
    const totalDays =
      (new Date(`${newDate}T00:00:00Z`).getTime() - new Date(`${istDate(original)}T00:00:00Z`).getTime()) /
      86_400_000;
    if (totalDays > MAX_DELAY_WEEKS * 7) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        `A box can be delayed up to ${MAX_DELAY_WEEKS} weeks in total`,
        {
          weeks: `Up to ${MAX_DELAY_WEEKS} weeks`,
        },
      );
    }
    await this.tx.run(async (session) => {
      const later = await this.boxes
        .find({
          planId: plan._id,
          status: { $in: ["scheduled", "skipped"] },
          scheduledFor: { $gt: box.scheduledFor },
        })
        .session(session)
        .lean<RefillBoxRecord[]>();
      for (const b of later)
        await this.boxes.updateOne(
          { _id: b._id },
          { $set: boxDates(addDays(istDate(b.scheduledFor), weeks * 7)) },
          { session },
        );
      await this.boxes.updateOne(
        { _id: box._id },
        { $set: { ...boxDates(newDate), delayedFrom: original } },
        { session },
      );
    });
    return this.view(userId);
  }

  /** Pauses for 1–3 months: future boxes move back by that long. */
  async pause(userId: string, months: number): Promise<RefillPlanView> {
    const plan = await this.livePlan(userId, true);
    if (plan.status !== "active")
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "Only an active plan can be paused");
    const now = this.clock.now();
    await this.tx.run(async (session) => {
      await this.plans.updateOne(
        { _id: plan._id },
        {
          $set: {
            status: "paused",
            pausedUntil: new Date(boxDates(addMonths(istDate(now), months)).scheduledFor),
          },
        },
        { session },
      );
      const future = await this.boxes
        .find({ planId: plan._id, status: { $in: ["scheduled", "skipped"] } })
        .session(session)
        .lean<RefillBoxRecord[]>();
      for (const b of future)
        await this.boxes.updateOne(
          { _id: b._id },
          { $set: boxDates(addMonths(istDate(b.scheduledFor), months)) },
          { session },
        );
    });
    return this.view(userId);
  }

  async resume(userId: string): Promise<RefillPlanView> {
    const plan = await this.livePlan(userId, true);
    if (plan.status !== "paused")
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "The plan isn't paused");
    await this.plans.updateOne({ _id: plan._id }, { $set: { status: "active" }, $unset: { pausedUntil: 1 } });
    return this.view(userId);
  }

  /** Cancels the plan, its unshipped boxes and the payment mandate. */
  async cancel(userId: string, reason: string, comment?: string): Promise<{ cancelled: true }> {
    const plan = await this.livePlan(userId, true);
    const mandate = plan.mandateId
      ? await this.mandates.findById(plan.mandateId).lean<MandateRecord>()
      : null;
    await this.tx.run(async (session) => {
      await this.plans.updateOne(
        { _id: plan._id },
        {
          $set: {
            status: "cancelled",
            cancelledAt: this.clock.now(),
            cancelReason: reason,
            ...(comment ? { cancelComment: comment } : {}),
          },
        },
        { session },
      );
      const open = await this.boxes
        .find({ planId: plan._id, status: { $in: ["scheduled", "skipped", "locked"] } })
        .session(session)
        .lean<RefillBoxRecord[]>();
      for (const b of open) await this.transitionBox(session, b._id, "cancelled");
      if (mandate)
        await this.mandates.updateOne({ _id: mandate._id }, { $set: { status: "cancelled" } }, { session });
    });
    if (mandate) await this.payments.deleteToken(mandate.razorpayCustomerId, mandate.razorpayTokenId);
    return { cancelled: true };
  }

  /** Ship future boxes to another saved address. */
  async setAddress(userId: string, addressId: string): Promise<RefillPlanView> {
    const plan = await this.livePlan(userId, true);
    const snap = await this.addresses.getSnapshot(userId, addressId);
    const address: PlanAddress = {
      addressId,
      name: snap.name,
      phone: snap.phone,
      line1: snap.line1,
      line2: snap.line2,
      city: snap.city,
      state: snap.state,
      pin: snap.pin,
    };
    await this.plans.updateOne({ _id: plan._id }, { $set: { shippingAddress: address } });
    return this.view(userId);
  }

  /** Starts a ₹1 Razorpay payment that registers a new card / UPI AutoPay for the plan. */
  async startPaymentUpdate(userId: string): Promise<PaymentSession> {
    const plan = await this.livePlan(userId, true);
    const user = await this.users.getById(userId);
    return this.payments.createMandateRegistration(
      userId,
      plan._id.toString(),
      {
        userId,
        name: `${user.firstName} ${user.lastName}`.trim() || plan.shippingAddress.name,
        email: user.email ?? null,
        phone: user.phone ?? plan.shippingAddress.phone,
      },
      this.cfg.REFILL_MANDATE_MAX_PAISE,
    );
  }

  /** Webhook for the ₹1 registration: new mandate, plan back to active, ₹1 refunded. */
  async onMandatePayment(entity: RazorpayPaymentEntity): Promise<void> {
    const payment = await this.payments.findByRazorpayOrder(entity.order_id);
    if (
      !payment ||
      payment.purpose !== "mandate" ||
      payment.status === "captured" ||
      payment.status === "refunded"
    )
      return;
    const plan = await this.plans.findById(payment.planId).lean<RefillPlanRecord>();
    const user = plan ? await this.users.findById(plan.userId.toString()) : null;
    await this.tx.run(async (session) => {
      const captured = await this.payments.markCaptured(session, entity);
      if (!plan || !user?.razorpayCustomerId || !captured?.razorpayTokenId) return;
      await this.replaceMandate(session, plan, {
        type: entity.method === "upi" ? "upi_autopay" : "card_emandate",
        razorpayCustomerId: user.razorpayCustomerId,
        razorpayTokenId: captured.razorpayTokenId,
        display: captured.display ?? "Saved payment method",
      });
      if (plan.status === "payment_failed")
        await this.plans.updateOne({ _id: plan._id }, { $set: { status: "active" } }, { session });
    });
    await this.payments
      .refund(payment._id, payment.amountPaise, "mandate_registration")
      .catch((err) => this.logger.warn({ err }, "Couldn't refund the ₹1 mandate payment"));
  }

  // ── Shared with the engine (T16) ──

  /** The only way a box changes state. */
  async transitionBox(
    session: ClientSession | null,
    boxId: Types.ObjectId | string,
    to: RefillBoxStatus,
    set: Record<string, unknown> = {},
    unset: Record<string, 1> = {},
  ): Promise<RefillBoxRecord> {
    const from = (Object.keys(BOX_TRANSITIONS) as RefillBoxStatus[]).filter((s) =>
      BOX_TRANSITIONS[s].includes(to),
    );
    const updated = await this.boxes
      .findOneAndUpdate(
        { _id: oid(String(boxId)), status: { $in: from } },
        { $set: { status: to, ...set }, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
        { session: session ?? undefined, returnDocument: "after" },
      )
      .lean<RefillBoxRecord>();
    if (updated) return updated;
    const current = await this.boxes.findById(boxId).session(session).lean<RefillBoxRecord>();
    if (!current) throw boxNotFound();
    if (current.status === to) return current;
    throw new AppException(
      ErrorCode.INVALID_TRANSITION,
      HttpStatus.CONFLICT,
      `Box can't go from ${current.status} to ${to}`,
    );
  }

  /** Keeps REFILL_UPCOMING_BOXES scheduled/locked boxes ahead of the plan. */
  async ensureUpcoming(session: ClientSession | null, planId: Types.ObjectId): Promise<void> {
    const plan = await this.plans.findById(planId).session(session).lean<RefillPlanRecord>();
    if (!plan || plan.status === "cancelled") return;
    const ahead = await this.boxes
      .countDocuments({ planId, status: { $in: ["scheduled", "locked"] } })
      .session(session);
    if (ahead >= REFILL_UPCOMING_BOXES) return;
    const last = await this.boxes
      .findOne({ planId, status: { $ne: "cancelled" } })
      .sort({ scheduledFor: -1 })
      .session(session)
      .lean<RefillBoxRecord>();
    let date = istDate(last?.scheduledFor ?? plan.memberSince);
    const docs = [];
    for (let i = ahead; i < REFILL_UPCOMING_BOXES; i++) {
      date = addMonths(date, plan.frequencyMonths);
      docs.push({
        planId,
        userId: plan.userId,
        ...boxDates(date),
        status: "scheduled" as const,
        chargeAttempts: 0,
      });
    }
    await this.boxes.create(docs, { session: session ?? undefined, ordered: true });
  }

  /** A box priced like a cart of Refill pairs (one Refill line per SKU). */
  async quoteItems(items: RefillPair[], userId?: string): Promise<Quote> {
    const counts = new Map<string, number>();
    for (const p of items) counts.set(p.sku, (counts.get(p.sku) ?? 0) + 1);
    return this.pricing.quote({
      userId,
      lines: [...counts].map(([sku, qty], i) => ({
        id: String(i),
        purchaseType: "refill" as const,
        picks: [sku],
        qty,
      })),
    });
  }

  /** The user's open plan; for viewing, the most recently cancelled one if nothing is open. */
  async livePlan(userId: string, mustBeOpen = false): Promise<RefillPlanRecord> {
    const user = new Types.ObjectId(userId);
    const open = await this.plans
      .findOne({ userId: user, status: { $ne: "cancelled" } })
      .lean<RefillPlanRecord>();
    const plan =
      open ??
      (mustBeOpen
        ? null
        : await this.plans.findOne({ userId: user }).sort({ cancelledAt: -1 }).lean<RefillPlanRecord>());
    if (!plan)
      throw new AppException(
        ErrorCode.REFILL_PLAN_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        "You don't have a Refill Plan yet",
      );
    return plan;
  }

  private async nextBox(planId: Types.ObjectId) {
    return this.boxes
      .findOne({ planId, status: { $in: UPCOMING } })
      .sort({ scheduledFor: 1 })
      .lean<RefillBoxRecord>();
  }

  private async editableBox(userId: string, boxId: string) {
    const plan = await this.livePlan(userId, true);
    const box = await this.boxes.findOne({ _id: oid(boxId), planId: plan._id }).lean<RefillBoxRecord>();
    if (!box) throw boxNotFound();
    if (box.status !== "scheduled" || box.locksAt <= this.clock.now()) {
      throw new AppException(
        ErrorCode.REFILL_BOX_LOCKED,
        HttpStatus.CONFLICT,
        "This box is locked and can't be changed",
      );
    }
    return { plan, box };
  }

  private async replaceMandate(
    session: ClientSession,
    plan: RefillPlanRecord,
    m: Pick<MandateDoc, "type" | "razorpayCustomerId" | "razorpayTokenId" | "display">,
  ) {
    if (plan.mandateId)
      await this.mandates.updateOne({ _id: plan.mandateId }, { $set: { status: "cancelled" } }, { session });
    const [mandate] = await this.mandates.create(
      [
        {
          ...m,
          userId: plan.userId,
          planId: plan._id,
          maxAmountPaise: this.cfg.REFILL_MANDATE_MAX_PAISE,
          status: "active",
        },
      ],
      { session },
    );
    await this.plans.updateOne({ _id: plan._id }, { $set: { mandateId: mandate!._id } }, { session });
  }

  /** For the engine: the mandate to charge, if active. */
  activeMandate(plan: RefillPlanRecord) {
    return plan.mandateId
      ? this.mandates.findOne({ _id: plan.mandateId, status: "active" }).lean<MandateRecord>()
      : Promise.resolve(null);
  }

  orderFor(box: RefillBoxRecord): Promise<OrderRecord | null> {
    return box.orderId ? this.orders.get(box.orderId) : Promise.resolve(null);
  }
}

function pairView(p: RefillPair, variants: Map<string, VariantInfo>) {
  const v = variants.get(p.sku);
  return {
    sku: p.sku,
    color: v?.color ?? "",
    colorName: v?.colorName ?? "",
    inseam: v?.inseam ?? null,
    size: v?.size ?? "",
  };
}

function oid(id: string) {
  if (!Types.ObjectId.isValid(id)) throw boxNotFound();
  return new Types.ObjectId(id);
}

const boxNotFound = () => new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Box not found");
