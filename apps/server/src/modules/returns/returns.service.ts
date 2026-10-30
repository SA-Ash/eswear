import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { InjectModel } from "@nestjs/mongoose";
import { type Model, Types } from "mongoose";
import { ErrorCode, formatINR, paise, type ReturnRequest, type ReturnView } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { CountersService } from "../../infra/mongo/counters.service";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { OutboxService } from "../../infra/outbox/outbox.service";
import { QueueName } from "../../infra/queue/queue-names";
import { QueueService } from "../../infra/queue/queue.service";
import { InventoryService } from "../catalog/inventory.service";
import { nextDocumentNumber } from "../orders/invoice.service";
import { itemsSummary, OrderNotifier } from "../orders/order-notifier";
import type { OrderRecord } from "../orders/order.schema";
import { returnableOf, toReturnView, unitsOf } from "../orders/order-views.service";
import { OrdersService } from "../orders/orders.service";
import { PaymentsService } from "../payments/payments.service";
import { StoreCreditService } from "../pricing/store-credit.service";
import { packageFor } from "../shipping/package";
import { ShippingService } from "../shipping/shipping.service";
import { UsersService } from "../users/users.service";
import type { ReturnTracking } from "./return-tracking";
import { type ReturnItem, ReturnDoc, type ReturnRecord } from "./return.schema";

const RETURN_NUMBER_BASE = 10_000;

/**
 * The 60-night wear trial (decisions.md §3): request → reverse pickup →
 * received → restock if resellable → refund (original method via
 * PaymentsService, or store credit) → order `partially_returned` / `returned`.
 */
@Injectable()
export class ReturnsService implements ReturnTracking {
  private readonly logger = new Logger(ReturnsService.name);

  constructor(
    @InjectModel(ReturnDoc.name) private readonly returns: Model<ReturnDoc>,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly storeCredit: StoreCreditService,
    private readonly inventory: InventoryService,
    private readonly shipping: ShippingService,
    private readonly notifier: OrderNotifier,
    private readonly users: UsersService,
    private readonly counters: CountersService,
    private readonly tx: MongoTx,
    private readonly outbox: OutboxService,
    private readonly queues: QueueService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async listForUser(userId: string): Promise<ReturnView[]> {
    const rows = await this.returns
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .lean<ReturnRecord[]>();
    return rows.map(toReturnView);
  }

  /** POST /me/orders/:id/returns. Checks the 60-night window and what's still returnable. */
  async request(
    userId: string,
    orderId: string,
    req: ReturnRequest & { refundTo: "original" | "store_credit" },
  ): Promise<ReturnView> {
    if (!this.cfg.RETURNS_ENABLED) {
      throw notAllowed(
        "For hygiene reasons underwear can't be returned. If your order arrived damaged, contact us within 48 hours of delivery.",
      );
    }
    const order = await this.orders.getForUser(userId, orderId);
    const existing = await this.returns.find({ orderId: order._id }).lean<ReturnRecord[]>();
    const returnable = returnableOf(order, existing, new Date(), this.cfg.RETURNS_ENABLED);
    if (!order.deliveredAt) {
      throw notAllowed("You can return items once the order is delivered");
    }
    if (!returnable.until || returnable.items.length === 0) {
      throw new AppException(
        ErrorCode.RETURN_WINDOW_CLOSED,
        HttpStatus.BAD_REQUEST,
        returnable.until && new Date() > returnable.until
          ? `The return window for this order ended on ${returnable.until.toISOString().slice(0, 10)}`
          : "Everything in this order has already been returned",
      );
    }
    const items: ReturnItem[] = [];
    for (const want of mergeItems(req.items)) {
      const left = returnable.items.find((r) => r.lineId === want.lineId && r.sku === want.sku);
      if (!left || want.qty > left.qty) {
        throw notAllowed(
          left ? `Only ${left.qty} of that item can be returned` : "That item isn't returnable",
          { items: `${want.lineId}/${want.sku}` },
        );
      }
      const line = order.items.find((l) => l.lineId === want.lineId)!;
      // Each unit's share of what was paid for the line (coupon included).
      const perUnit = Math.floor(line.total / (line.qty * line.pairs));
      items.push({
        lineId: want.lineId,
        sku: want.sku,
        qty: want.qty,
        title: line.title,
        refundPaise: perUnit * want.qty,
      });
    }
    // COD and store-credit orders have no card/UPI to refund to.
    const refundTo =
      order.payment.method === "cod" || order.payment.method === "store_credit"
        ? "store_credit"
        : req.refundTo;
    if (req.refundTo === "original" && refundTo === "store_credit") {
      throw notAllowed("Cash on delivery orders are refunded as store credit", {
        refundTo: "Choose store credit",
      });
    }

    const created = await this.tx.run(async (session) => {
      const seq = await this.counters.next("return", session);
      const [doc] = await this.returns.create(
        [
          {
            number: `RT-${RETURN_NUMBER_BASE + seq}`,
            orderId: order._id,
            orderNumber: order.number,
            userId: order.userId,
            items,
            reason: req.reason,
            comment: req.comment,
            refundTo,
            status: "requested",
          },
        ],
        { session },
      );
      await this.outbox.add(session, {
        type: "ReturnRequested",
        payload: { returnId: doc!._id.toString(), orderId: order._id.toString(), userId },
      });
      return doc!.toObject() as ReturnRecord;
    });
    await this.queues.add(
      QueueName.ShipmentsCreate,
      "return-pickup",
      { returnId: created._id.toString() },
      { jobId: `return__${created._id.toString()}` },
    );
    await this.message(created, order, "return.requested");
    return toReturnView(created);
  }

  /** `shipments.create` / `return-pickup` (worker): books the reverse pickup. Idempotent. */
  async schedulePickup(returnId: string): Promise<void> {
    const ret = await this.returns.findById(returnId).lean<ReturnRecord>();
    if (!ret || ret.pickup?.awb || ret.status !== "requested") return;
    const order = (await this.orders.get(ret.orderId))!;
    const result = await this.shipping.createReturn({
      returnNumber: ret.number,
      orderNumber: ret.orderNumber,
      requestedAt: ret.createdAt,
      pickup: { ...order.shippingAddress, email: order.contact.email ?? undefined },
      items: ret.items.map((i) => ({
        name: i.title,
        sku: i.sku,
        units: i.qty,
        sellingPricePaise: Math.round(i.refundPaise / i.qty),
        hsn: hsnOf(order, i.lineId),
      })),
      totalPaise: ret.items.reduce((n, i) => n + i.refundPaise, 0),
      package: packageFor(
        ret.items.map((i) => ({ kind: i.sku.startsWith("ACC-") ? "accessory" : "brief", units: i.qty })),
      ),
    });
    const updated = await this.returns
      .findOneAndUpdate(
        { _id: ret._id, status: "requested" },
        {
          $set: {
            status: "pickup_scheduled",
            pickup: { shipmentId: result.shipmentId, awb: result.awb, courier: result.courierName },
          },
        },
        { returnDocument: "after" },
      )
      .lean<ReturnRecord>();
    if (updated) await this.message(updated, order, "return.pickup_scheduled");
  }

  /** Courier updates for a pickup AWB; "DELIVERED" means it reached our warehouse. */
  async applyTracking(awb: string, courierStatus: string): Promise<boolean> {
    const ret = await this.returns.findOne({ "pickup.awb": awb }).lean<ReturnRecord>();
    if (!ret) return false;
    await this.returns.updateOne(
      { _id: ret._id },
      { $set: { "pickup.status": courierStatus.toUpperCase() } },
    );
    // Wear-trial returns are worn: not resellable unless checked by hand (scripts/mark-return-received).
    if (courierStatus.trim().toUpperCase() === "DELIVERED")
      await this.markReceived(ret._id.toString(), { resellable: false });
    return true;
  }

  /**
   * The parcel is back: restock if resellable, issue the credit note, refund,
   * and mark the order (partially) returned. Idempotent.
   */
  async markReceived(returnId: string, opts: { resellable: boolean }): Promise<ReturnView> {
    const ret = await this.returns.findById(returnId).lean<ReturnRecord>();
    if (!ret) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Return not found");
    if (!["requested", "pickup_scheduled"].includes(ret.status)) return toReturnView(ret);
    const amount = ret.items.reduce((n, i) => n + i.refundPaise, 0);
    const creditNote = await nextDocumentNumber(this.counters, "CN");

    const order = await this.tx.run(async (session) => {
      const claimed = await this.returns
        .findOneAndUpdate(
          { _id: ret._id, status: { $in: ["requested", "pickup_scheduled"] } },
          {
            $set: {
              status: "received",
              receivedAt: new Date(),
              resellable: opts.resellable,
              refund: { to: ret.refundTo, amount, status: "pending", creditNote },
            },
          },
          { session, returnDocument: "after" },
        )
        .lean<ReturnRecord>();
      if (!claimed) return null;
      if (opts.resellable) {
        for (const i of ret.items) await this.inventory.restock(session, i.sku, i.qty, "return", ret.number);
      }
      const current = (await this.orders.get(ret.orderId, session))!;
      const all = await this.returns
        .find({ orderId: ret.orderId, status: { $in: ["received", "refunded"] } })
        .session(session)
        .lean<ReturnRecord[]>();
      const returnedUnits = all.flatMap((r) => r.items).reduce((n, i) => n + i.qty, 0);
      const totalUnits = [...unitsOf(current).values()].reduce((n, u) => n + u.qty, 0);
      const to = returnedUnits >= totalUnits ? "returned" : "partially_returned";
      const updated = await this.orders.transition(
        session,
        ret.orderId,
        to,
        `Return ${ret.number} received`,
        {
          "totals.refunded": (current.totals.refunded ?? 0) + amount,
        },
      );
      if (ret.refundTo === "store_credit") {
        await this.storeCredit.credit(session, ret.userId.toString(), amount, "refund", {
          orderId: ret.orderId.toString(),
          note: ret.number,
        });
        await this.returns.updateOne(
          { _id: ret._id },
          { $set: { status: "refunded", "refund.status": "processed" } },
          { session },
        );
        await this.outbox.add(session, {
          type: "ReturnRefunded",
          payload: {
            returnId,
            orderId: ret.orderId.toString(),
            userId: ret.userId.toString(),
            amountPaise: amount,
            to: "store_credit",
          },
        });
      }
      return updated;
    });
    if (!order) return toReturnView((await this.returns.findById(returnId).lean<ReturnRecord>())!);

    if (ret.refundTo === "original") await this.refundToSource(returnId, order, amount);
    const done = (await this.returns.findById(returnId).lean<ReturnRecord>())!;
    if (done.status === "refunded") await this.message(done, order, "return.refunded");
    return toReturnView(done);
  }

  /** `refund.processed` / `refund.failed` webhooks for refunds that were still pending. */
  async onRefundUpdate(razorpayRefundId: string, status: "processed" | "failed"): Promise<void> {
    const ret = await this.tx.run(async (session) => {
      const updated = await this.returns
        .findOneAndUpdate(
          { "refund.razorpayRefundId": razorpayRefundId, "refund.status": "pending" },
          { $set: { "refund.status": status, ...(status === "processed" ? { status: "refunded" } : {}) } },
          { session, returnDocument: "after" },
        )
        .lean<ReturnRecord>();
      if (updated && status === "processed") {
        await this.outbox.add(session, {
          type: "ReturnRefunded",
          payload: {
            returnId: updated._id.toString(),
            orderId: updated.orderId.toString(),
            userId: updated.userId.toString(),
            amountPaise: updated.refund!.amount,
            to: "original",
          },
        });
      }
      return updated;
    });
    if (!ret) return;
    if (status === "failed") {
      this.logger.error(
        { returnId: ret._id.toString(), razorpayRefundId },
        "Refund failed at Razorpay: needs a manual refund",
      );
      return;
    }
    const order = await this.orders.get(ret.orderId);
    if (order) await this.message(ret, order, "return.refunded");
  }

  private async refundToSource(returnId: string, order: OrderRecord, amount: number): Promise<void> {
    const payment = await this.payments.findForOrder(order._id);
    // Part of the order may have been paid with store credit: card/UPI gets at most what it paid.
    const refundable = payment
      ? payment.amountPaise -
        payment.refunds.filter((r) => r.status !== "failed").reduce((n, r) => n + r.amountPaise, 0)
      : 0;
    const toSource = Math.min(amount, Math.max(0, refundable));
    const toCredit = amount - toSource;
    let status: "pending" | "processed" | "failed" = "processed";
    let razorpayRefundId: string | undefined;
    if (toSource > 0) {
      try {
        const r = await this.payments.refund(payment!._id, toSource, "return", returnId);
        status = r.status;
        razorpayRefundId = r.id;
      } catch (err) {
        this.logger.error({ err, returnId }, "Refund to source failed");
        status = "failed";
      }
    }
    if (toCredit > 0) {
      await this.tx.run((session) =>
        this.storeCredit.credit(session, order.userId.toString(), toCredit, "refund", {
          orderId: order._id.toString(),
          note: `Return ${returnId}`,
        }),
      );
    }
    await this.tx.run(async (session) => {
      await this.returns.updateOne(
        { _id: returnId },
        {
          $set: {
            "refund.status": status,
            ...(razorpayRefundId ? { "refund.razorpayRefundId": razorpayRefundId } : {}),
            ...(status === "processed" ? { status: "refunded" } : {}),
          },
        },
        { session },
      );
      if (status === "processed") {
        await this.outbox.add(session, {
          type: "ReturnRefunded",
          payload: {
            returnId,
            orderId: order._id.toString(),
            userId: order.userId.toString(),
            amountPaise: amount,
            to: "original",
          },
        });
      }
    });
  }

  private async message(
    ret: ReturnRecord,
    order: OrderRecord,
    template: "return.requested" | "return.pickup_scheduled" | "return.refunded",
  ) {
    const user = await this.users.findById(order.userId.toString());
    await this.notifier.send(template, order, {
      firstName: user?.firstName ?? "",
      orderNumber: order.number,
      returnNumber: ret.number,
      itemsSummary: itemsSummary({
        items: ret.items.map((i) => ({ ...order.items.find((l) => l.lineId === i.lineId)!, qty: i.qty })),
      }),
      amount: formatINR(paise(ret.refund?.amount ?? ret.items.reduce((n, i) => n + i.refundPaise, 0))),
      refundTo: ret.refundTo,
      awb: ret.pickup?.awb ?? null,
      orderUrl: this.notifier.orderUrl(order),
    });
  }
}

function mergeItems(items: { lineId: string; sku: string; qty: number }[]) {
  const m = new Map<string, { lineId: string; sku: string; qty: number }>();
  for (const i of items) {
    const k = `${i.lineId}|${i.sku}`;
    m.set(k, { ...i, qty: (m.get(k)?.qty ?? 0) + i.qty });
  }
  return [...m.values()];
}

const hsnOf = (order: OrderRecord, lineId: string) =>
  order.items.find((l) => l.lineId === lineId)?.gst.hsn ?? "6107";

const notAllowed = (message: string, fields?: Record<string, string>) =>
  new AppException(ErrorCode.RETURN_NOT_ALLOWED, HttpStatus.BAD_REQUEST, message, fields);
