import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type ClientSession, type Model, Types } from "mongoose";
import { ErrorCode, type OrderStatus } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { CountersService } from "../../infra/mongo/counters.service";
import { OrderDoc, type OrderRecord } from "./order.schema";

/** Allowed moves. Anything else is a bug (INVALID_TRANSITION). */
export const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ["paid", "expired", "cancelled"],
  // A payment can land after the hold expired; if stock is still there the order goes ahead.
  expired: ["paid", "cancelled"],
  paid: ["processing", "shipped", "cancelled"],
  processing: ["shipped", "cancelled"],
  shipped: ["out_for_delivery", "delivered"],
  out_for_delivery: ["delivered"],
  delivered: ["partially_returned", "returned"],
  partially_returned: ["partially_returned", "returned"],
  returned: [],
  cancelled: [],
};

/** Orders that count as "placed" (first-order coupons, history). */
export const PLACED_STATUSES: OrderStatus[] = [
  "paid",
  "processing",
  "shipped",
  "out_for_delivery",
  "delivered",
  "partially_returned",
  "returned",
];

const ORDER_NUMBER_BASE = 20_000;

export type NewOrder = Omit<
  OrderDoc,
  "number" | "status" | "timeline" | "createdAt" | "updatedAt" | "userId"
> & {
  userId: string;
};

/**
 * The only code that writes `orders`. Independent of the cart so Refill
 * renewals (T16) can create and pay orders too.
 */
@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(OrderDoc.name) private readonly orders: Model<OrderDoc>,
    private readonly counters: CountersService,
  ) {}

  /** New order in `pending_payment` with an `ES-#####` number (inside the checkout transaction). */
  async createPending(session: ClientSession, order: NewOrder): Promise<OrderRecord> {
    const seq = await this.counters.next("order", session);
    const [doc] = await this.orders.create(
      [
        {
          ...order,
          userId: new Types.ObjectId(order.userId),
          number: `ES-${ORDER_NUMBER_BASE + seq}`,
          status: "pending_payment",
          timeline: [{ status: "pending_payment", at: new Date() }],
        },
      ],
      { session },
    );
    return doc!.toObject() as OrderRecord;
  }

  /**
   * Moves an order to `to` if that's allowed from its current status, adding
   * a timeline entry. Moving to the status it already has is a no-op
   * (webhooks repeat). Extra fields can be set in the same update.
   */
  async transition(
    session: ClientSession | null,
    orderId: string | Types.ObjectId,
    to: OrderStatus,
    note?: string,
    set: Record<string, unknown> = {},
  ): Promise<OrderRecord> {
    const from = (Object.keys(TRANSITIONS) as OrderStatus[]).filter((s) => TRANSITIONS[s].includes(to));
    const _id = new Types.ObjectId(String(orderId));
    const updated = await this.orders
      .findOneAndUpdate(
        { _id, status: { $in: from } },
        {
          $set: { status: to, ...set },
          $push: { timeline: { status: to, at: new Date(), ...(note ? { note } : {}) } },
        },
        { session, returnDocument: "after" },
      )
      .lean<OrderRecord>();
    if (updated) return updated;
    const current = await this.orders.findById(_id).session(session).lean<OrderRecord>();
    if (!current) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Order not found");
    if (current.status === to && to !== "partially_returned") return current;
    throw new AppException(
      ErrorCode.INVALID_TRANSITION,
      HttpStatus.CONFLICT,
      `Order ${current.number} can't go from ${current.status} to ${to}`,
    );
  }

  /** Payment captured or COD confirmed. */
  markPaid(
    session: ClientSession,
    orderId: string | Types.ObjectId,
    payment: {
      status: OrderDoc["payment"]["status"];
      razorpayPaymentId?: string;
      display?: string;
      method?: OrderDoc["payment"]["method"];
    },
    note?: string,
  ): Promise<OrderRecord> {
    const set: Record<string, unknown> = { placedAt: new Date(), "payment.status": payment.status };
    if (payment.razorpayPaymentId) set["payment.razorpayPaymentId"] = payment.razorpayPaymentId;
    if (payment.display) set["payment.display"] = payment.display;
    if (payment.method) set["payment.method"] = payment.method;
    return this.transition(session, orderId, "paid", note, set);
  }

  async update(
    session: ClientSession | null,
    orderId: string | Types.ObjectId,
    set: Record<string, unknown>,
    push?: Record<string, unknown>,
  ) {
    await this.orders.updateOne(
      { _id: new Types.ObjectId(String(orderId)) },
      { $set: set, ...(push ? { $push: push } : {}) },
      { session: session ?? undefined },
    );
  }

  get(orderId: string | Types.ObjectId, session?: ClientSession | null): Promise<OrderRecord | null> {
    if (!Types.ObjectId.isValid(String(orderId))) return Promise.resolve(null);
    return this.orders
      .findById(orderId)
      .session(session ?? null)
      .lean<OrderRecord>()
      .exec();
  }

  /** The user's order, or 404 (other people's orders don't exist for them). */
  async getForUser(userId: string, orderId: string): Promise<OrderRecord> {
    const order = Types.ObjectId.isValid(orderId)
      ? await this.orders.findOne({ _id: orderId, userId: new Types.ObjectId(userId) }).lean<OrderRecord>()
      : null;
    if (!order) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Order not found");
    return order;
  }

  findByIdempotencyKey(userId: string, key: string) {
    return this.orders
      .findOne({ userId: new Types.ObjectId(userId), idempotencyKey: key })
      .lean<OrderRecord>();
  }

  findByRazorpayOrder(razorpayOrderId: string, session?: ClientSession | null) {
    return this.orders
      .findOne({ "payment.razorpayOrderId": razorpayOrderId })
      .session(session ?? null)
      .lean<OrderRecord>();
  }

  findByAwb(awb: string) {
    return this.orders.findOne({ "shipment.awb": awb }).lean<OrderRecord>();
  }

  /** Verified buyer: a delivered (possibly since returned) order containing the product. */
  async hasDeliveredProduct(userId: string, productId: string): Promise<boolean> {
    return !!(await this.orders.exists({
      userId: new Types.ObjectId(userId),
      status: { $in: ["delivered", "partially_returned", "returned"] },
      "items.productId": productId,
    }));
  }

  placedOrderCount(userId: string): Promise<number> {
    return this.orders.countDocuments({
      userId: new Types.ObjectId(userId),
      status: { $in: PLACED_STATUSES },
    });
  }

  /** Pairs (not accessories) per delivered order, for "Your drawer" (T19). */
  async deliveredPairs(userId: string): Promise<{ deliveredAt: Date; pairs: number }[]> {
    const rows = await this.orders
      .find(
        { userId: new Types.ObjectId(userId), deliveredAt: { $exists: true } },
        { deliveredAt: 1, items: 1 },
      )
      .lean<Pick<OrderRecord, "deliveredAt" | "items">[]>();
    return rows.map((o) => ({
      deliveredAt: o.deliveredAt!,
      pairs: o.items.reduce((n, l) => n + l.qty * l.picks.filter((p) => p.inseam !== null).length, 0),
    }));
  }

  async listForUser(userId: string, filter: Record<string, unknown>, page: number, pageSize: number) {
    const q = { userId: new Types.ObjectId(userId), status: { $in: PLACED_STATUSES }, ...filter };
    const [items, total] = await Promise.all([
      this.orders
        .find(q)
        .sort({ placedAt: -1, createdAt: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean<OrderRecord[]>(),
      this.orders.countDocuments(q),
    ]);
    return { items, total };
  }
}
