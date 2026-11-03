import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type ClientSession, type Model, Types } from "mongoose";
import { ErrorCode, type PaymentSession, type SavedPaymentMethod } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { UsersService } from "../users/users.service";
import { MockPaymentProvider } from "./mock.provider";
import { PAYMENT_PROVIDER, type PaymentProvider } from "./payment-provider";
import { PaymentDoc, type PaymentRecord } from "./payment.schema";

/** The parts of a Razorpay payment entity we use (webhook payload). */
export interface RazorpayPaymentEntity {
  id: string;
  order_id: string;
  amount: number;
  method?: string;
  status?: string;
  vpa?: string | null;
  bank?: string | null;
  wallet?: string | null;
  card?: { last4?: string; network?: string } | null;
  error_code?: string | null;
  error_description?: string | null;
  /** Set when the payment registered a recurring token (Refill). */
  token_id?: string | null;
}

/** "UPI · name@okhdfc", "Visa •••• 4821", "Net banking · HDFC". */
export function paymentDisplay(
  p: Pick<RazorpayPaymentEntity, "method" | "vpa" | "bank" | "wallet" | "card">,
): string {
  switch (p.method) {
    case "upi":
      return p.vpa ? `UPI · ${p.vpa}` : "UPI";
    case "card":
      return `${p.card?.network ?? "Card"} •••• ${p.card?.last4 ?? "····"}`;
    case "netbanking":
      return p.bank ? `Net banking · ${p.bank}` : "Net banking";
    case "wallet":
      return p.wallet ? `Wallet · ${p.wallet}` : "Wallet";
    case "emi":
      return "EMI";
    case "cardless_emi":
    case "paylater":
      return "Pay later";
    default:
      return "Online payment";
  }
}

export type Who = { userId: string; name: string; email: string | null; phone: string };

/** What registering a new Refill payment method costs (refunded straight away). */
export const MANDATE_REGISTRATION_PAISE = 100;

/** Razorpay orders, payments, refunds and saved methods. Refunds go only through `refund`. */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  /**
   * Test payments (development): the simulator, alongside real Razorpay keys.
   * The same instance as `provider` when that's already the mock.
   */
  private readonly testProvider: PaymentProvider;

  constructor(
    @InjectModel(PaymentDoc.name) private readonly payments: Model<PaymentDoc>,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    private readonly users: UsersService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {
    this.testProvider = provider.name === "mock" ? provider : new MockPaymentProvider();
  }

  get providerName() {
    return this.provider.name;
  }

  /** "Test payment" at checkout: never in production, except a staging build that opted into the mock. */
  get testPaymentsAllowed() {
    return !this.cfg.isProduction || this.cfg.PAYMENTS_ALLOW_MOCK;
  }

  /** The provider a payment (or a recurring token) belongs to. */
  private providerFor(p: { provider?: string } | string): PaymentProvider {
    const test = typeof p === "string" ? p.includes("_mock") : p.provider === "mock";
    return test ? this.testProvider : this.provider;
  }

  verifyWebhook(raw: Buffer, signature: string | undefined) {
    return this.provider.verifyWebhook(raw, signature);
  }

  /** Creates the Razorpay order for an order's total (one per order; reused on retries). */
  async createFor(
    order: { _id: Types.ObjectId; number: string; userId: Types.ObjectId; totals: { total: number } },
    opts: { recurring?: { customerId: string; maxAmountPaise: number }; test?: boolean } = {},
  ): Promise<PaymentRecord> {
    const existing = await this.payments.findOne({ orderId: order._id }).lean<PaymentRecord>();
    if (existing) return existing;
    const provider = opts.test ? this.testProvider : this.provider;
    const rzp = await provider.createOrder({
      amountPaise: order.totals.total,
      receipt: order.number,
      notes: { orderId: order._id.toString(), orderNumber: order.number },
      recurring: opts.recurring,
    });
    const [doc] = await this.payments.create([
      {
        orderId: order._id,
        userId: order.userId,
        provider: provider.name,
        razorpayOrderId: rzp.id,
        amountPaise: order.totals.total,
        status: "created",
        recurring: !!opts.recurring,
      },
    ]);
    return doc!.toObject() as PaymentRecord;
  }

  /**
   * ₹1 payment that registers a new card / UPI AutoPay for a Refill plan
   * (PATCH /me/refill/payment). Refunded once captured.
   */
  async createMandateRegistration(
    userId: string,
    planId: string,
    who: Who,
    maxAmountPaise: number,
  ): Promise<PaymentSession> {
    const customerId = await this.customerId(who);
    if (!customerId) {
      throw new AppException(
        ErrorCode.SERVICE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        "Payments are unavailable right now",
      );
    }
    const rzp = await this.provider.createOrder({
      amountPaise: MANDATE_REGISTRATION_PAISE,
      receipt: `mandate-${planId}`.slice(0, 40),
      notes: { planId, purpose: "mandate" },
      recurring: { customerId, maxAmountPaise },
    });
    const [doc] = await this.payments.create([
      {
        userId: new Types.ObjectId(userId),
        planId: new Types.ObjectId(planId),
        provider: this.provider.name,
        purpose: "mandate",
        razorpayOrderId: rzp.id,
        amountPaise: MANDATE_REGISTRATION_PAISE,
        status: "created",
        recurring: true,
      },
    ]);
    return this.session(doc!.toObject() as PaymentRecord, who, null);
  }

  /** Charges a Refill box to the plan's token. The payment doc links it to the box's order. */
  async chargeRecurring(input: {
    orderId: Types.ObjectId;
    orderNumber: string;
    userId: string;
    planId: string;
    customerId: string;
    tokenId: string;
    amountPaise: number;
    email: string | null;
    contact: string;
    /** The mandate's label ("Visa •••• 4821"). */
    display: string;
  }) {
    // A plan started with a test payment renews through the simulator too.
    const provider = this.providerFor(input.tokenId);
    const charge = await provider.chargeRecurring({
      customerId: input.customerId,
      tokenId: input.tokenId,
      amountPaise: input.amountPaise,
      receipt: input.orderNumber,
      notes: { orderId: input.orderId.toString(), orderNumber: input.orderNumber, planId: input.planId },
      email: input.email,
      contact: input.contact,
    });
    await this.payments.create([
      {
        orderId: input.orderId,
        userId: new Types.ObjectId(input.userId),
        planId: new Types.ObjectId(input.planId),
        provider: provider.name,
        purpose: "refill",
        razorpayOrderId: charge.razorpayOrderId,
        amountPaise: input.amountPaise,
        status: charge.status === "failed" ? "failed" : "created",
        recurring: true,
        razorpayTokenId: input.tokenId,
        display: input.display,
        ...(charge.error ? { errorCode: "RECURRING_DECLINED", errorDescription: charge.error } : {}),
      },
    ]);
    return charge;
  }

  async deleteToken(customerId: string, tokenId: string): Promise<void> {
    await this.providerFor(tokenId)
      .deleteToken(customerId, tokenId)
      .catch((err) => this.logger.warn({ err, tokenId }, "Couldn't delete a Razorpay token"));
  }

  /** What the browser needs to open (or reopen) Razorpay Checkout. */
  async session(payment: PaymentRecord, who: Who, method: string | null): Promise<PaymentSession> {
    const provider = this.providerFor(payment);
    return {
      provider: provider.name,
      keyId: provider.keyId,
      razorpayOrderId: payment.razorpayOrderId,
      amount: payment.amountPaise,
      currency: "INR",
      method,
      customerId: await this.customerId(who),
      recurring: payment.recurring ?? false,
      prefill: { name: who.name, email: who.email, contact: who.phone },
    };
  }

  /**
   * Checkout's success handler → a verified, captured payment entity, or null
   * when the signature, owner or amount doesn't check out. Captures it first
   * if the account doesn't auto-capture.
   */
  async verifyCheckout(
    userId: string,
    input: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string },
  ): Promise<RazorpayPaymentEntity | null> {
    const payment = await this.payments
      .findOne({ razorpayOrderId: input.razorpayOrderId })
      .lean<PaymentRecord>();
    if (!payment || payment.userId.toString() !== userId) return null;
    const provider = this.providerFor(payment);
    if (!provider.verifyCheckout(input.razorpayOrderId, input.razorpayPaymentId, input.razorpaySignature))
      return null;
    let entity = (await provider.fetchPayment(input.razorpayPaymentId)) as unknown as RazorpayPaymentEntity;
    if (entity.order_id !== input.razorpayOrderId || entity.amount !== payment.amountPaise) return null;
    if (entity.status === "authorized") {
      entity = (await provider.capturePayment(entity.id, entity.amount)) as unknown as RazorpayPaymentEntity;
    }
    return entity.status === "captured" ? entity : null;
  }

  /** The order's payment that still has money on it (captured or partly refunded), newest first. */
  refundableForOrder(orderId: Types.ObjectId | string) {
    return this.payments
      .findOne({
        orderId: new Types.ObjectId(String(orderId)),
        status: { $in: ["captured", "partially_refunded"] },
      })
      .sort({ createdAt: -1 })
      .lean<PaymentRecord>();
  }

  findForOrder(orderId: Types.ObjectId | string) {
    return this.payments.findOne({ orderId: new Types.ObjectId(String(orderId)) }).lean<PaymentRecord>();
  }

  findByRazorpayOrder(razorpayOrderId: string, session?: ClientSession | null) {
    return this.payments
      .findOne({ razorpayOrderId })
      .session(session ?? null)
      .lean<PaymentRecord>();
  }

  /** Records a captured payment (idempotent). */
  async markCaptured(session: ClientSession, entity: RazorpayPaymentEntity): Promise<PaymentRecord | null> {
    // Recurring charges arrive without card / UPI details: keep the mandate's label then.
    const detailed = !!(entity.card?.last4 || entity.vpa || entity.bank || entity.wallet);
    const existing = detailed
      ? null
      : await this.payments
          .findOne({ razorpayOrderId: entity.order_id }, { display: 1 })
          .session(session)
          .lean<PaymentRecord>();
    return this.payments
      .findOneAndUpdate(
        { razorpayOrderId: entity.order_id },
        {
          $set: {
            status: "captured",
            razorpayPaymentId: entity.id,
            method: entity.method,
            display: existing?.display ?? paymentDisplay(entity),
            ...(entity.token_id ? { razorpayTokenId: entity.token_id } : {}),
          },
          $unset: { errorCode: 1, errorDescription: 1 },
        },
        { session, returnDocument: "after" },
      )
      .lean<PaymentRecord>();
  }

  /** A failed attempt. Ignored once captured (Razorpay can send a late failure for an earlier attempt). */
  async markFailed(entity: RazorpayPaymentEntity): Promise<PaymentRecord | null> {
    return this.payments
      .findOneAndUpdate(
        {
          razorpayOrderId: entity.order_id,
          status: { $nin: ["captured", "refunded", "partially_refunded"] },
        },
        {
          $set: {
            status: "failed",
            errorCode: entity.error_code ?? "UNKNOWN",
            errorDescription: entity.error_description ?? "Payment failed",
          },
        },
        { returnDocument: "after" },
      )
      .lean<PaymentRecord>();
  }

  /**
   * **The only way to refund.** Partial refunds add up; never more than captured.
   * Returns the refund as recorded (status pending until Razorpay's webhook, or processed).
   */
  async refund(paymentId: Types.ObjectId | string, amountPaise: number, reason: string, returnId?: string) {
    const payment = await this.payments.findById(paymentId).lean<PaymentRecord>();
    if (!payment?.razorpayPaymentId || !["captured", "partially_refunded"].includes(payment.status)) {
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "This payment can't be refunded");
    }
    const refunded = payment.refunds
      .filter((r) => r.status !== "failed")
      .reduce((n, r) => n + r.amountPaise, 0);
    if (amountPaise <= 0 || refunded + amountPaise > payment.amountPaise) {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        "Refund is more than what's left on this payment",
      );
    }
    const r = await this.providerFor(payment).refund(payment.razorpayPaymentId, amountPaise, {
      reason,
      ...(returnId ? { returnId } : {}),
    });
    const total = refunded + amountPaise;
    await this.payments.updateOne(
      { _id: payment._id },
      {
        $push: {
          refunds: {
            razorpayRefundId: r.id,
            amountPaise,
            status: r.status,
            reason,
            ...(returnId ? { returnId } : {}),
            at: new Date(),
          },
        },
        $set: { status: total >= payment.amountPaise ? "refunded" : "partially_refunded" },
      },
    );
    return r;
  }

  /** refund.processed / refund.failed webhooks. Returns the payment and refund entry it updated. */
  async updateRefund(razorpayRefundId: string, status: "processed" | "failed") {
    const payment = await this.payments
      .findOneAndUpdate(
        { "refunds.razorpayRefundId": razorpayRefundId },
        { $set: { "refunds.$.status": status } },
        { returnDocument: "after" },
      )
      .lean<PaymentRecord>();
    return payment
      ? { payment, refund: payment.refunds.find((r) => r.razorpayRefundId === razorpayRefundId)! }
      : null;
  }

  async savedMethods(userId: string): Promise<SavedPaymentMethod[]> {
    const user = await this.users.findById(userId);
    if (!user?.razorpayCustomerId) return [];
    try {
      const tokens = await this.provider.listTokens(user.razorpayCustomerId);
      return tokens.map((t) => ({
        id: t.id,
        method: t.method,
        brand: t.brand,
        last4: t.last4,
        expiry:
          t.expMonth && t.expYear
            ? `${String(t.expMonth).padStart(2, "0")}/${String(t.expYear).slice(-2)}`
            : null,
        display:
          t.method === "upi" && t.vpa ? `UPI · ${t.vpa}` : `${t.brand ?? "Card"} •••• ${t.last4 ?? "····"}`,
      }));
    } catch (err) {
      this.logger.warn({ err, userId }, "Couldn't load saved payment methods");
      throw new AppException(
        ErrorCode.SERVICE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        "Saved payment methods are unavailable right now",
      );
    }
  }

  async deleteMethod(userId: string, tokenId: string): Promise<void> {
    const user = await this.users.findById(userId);
    const owned =
      user?.razorpayCustomerId &&
      (await this.provider.listTokens(user.razorpayCustomerId)).some((t) => t.id === tokenId);
    if (!owned) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Payment method not found");
    await this.provider.deleteToken(user!.razorpayCustomerId!, tokenId);
  }

  /** Razorpay customer for saved cards/UPI (created once; failures just mean no saved methods). */
  async customerId(who: Who): Promise<string | null> {
    const user = await this.users.findById(who.userId);
    if (user?.razorpayCustomerId) return user.razorpayCustomerId;
    try {
      const { id } = await this.provider.createCustomer({
        name: who.name || "SWEAR customer",
        email: who.email ?? undefined,
        contact: who.phone,
      });
      await this.users.setRazorpayCustomerId(who.userId, id);
      return id;
    } catch (err) {
      this.logger.warn({ err }, "Couldn't create a Razorpay customer");
      return null;
    }
  }
}
