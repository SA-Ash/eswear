import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import type { ClientSession } from "mongoose";
import {
  type CheckoutRequest,
  type CheckoutResponse,
  type CheckoutStatus,
  ErrorCode,
  type Quote,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { OutboxService } from "../../infra/outbox/outbox.service";
import { CartService, type CheckoutLine } from "../cart/cart.service";
import { InventoryService } from "../catalog/inventory.service";
import { PaymentsService, type RazorpayPaymentEntity } from "../payments/payments.service";
import { CouponsService } from "../pricing/coupons.service";
import { PricingService } from "../pricing/pricing.service";
import { StoreCreditService } from "../pricing/store-credit.service";
import { ShippingService } from "../shipping/shipping.service";
import { AddressesService } from "../users/addresses.service";
import { UsersService } from "../users/users.service";
import type { OrderLine, OrderRecord } from "./order.schema";
import { OrdersService } from "./orders.service";

type ParsedCheckout = Omit<CheckoutRequest, "contact"> & { contact: { email?: string; phone: string } };

/** Units per SKU an order needs from the warehouse (a 3-pack of Black M → 3 × qty). */
export function stockLines(items: Pick<OrderLine, "picks" | "qty">[]) {
  return items.flatMap((i) => i.picks.map((p) => ({ sku: p.sku, qty: i.qty })));
}

/**
 * Checkout (04b) and payment confirmation. The Razorpay **webhook** is the
 * source of truth for payment, never the browser callback.
 */
@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    private readonly tx: MongoTx,
    private readonly outbox: OutboxService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly cart: CartService,
    private readonly pricing: PricingService,
    private readonly inventory: InventoryService,
    private readonly coupons: CouponsService,
    private readonly storeCredit: StoreCreditService,
    private readonly shipping: ShippingService,
    private readonly addresses: AddressesService,
    private readonly users: UsersService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /**
   * Re-quotes the cart, validates address/PIN/delivery/payment, then in one
   * transaction creates the order (`pending_payment`), holds stock for 15
   * minutes and writes `OrderCreated`. COD and fully-store-credit orders are
   * confirmed in the same transaction. Prepaid orders get a Razorpay order.
   */
  async checkout(userId: string, req: ParsedCheckout, idempotencyKey: string): Promise<CheckoutResponse> {
    // The interceptor replays recent repeats; this catches repeats after its 24 h window.
    const previous = await this.orders.findByIdempotencyKey(userId, idempotencyKey);
    if (previous) return this.response(previous);

    const { lines, couponCode, unavailable } = await this.cart.toCheckoutLines(userId);
    if (!lines.length && !unavailable.length) {
      throw new AppException(ErrorCode.CART_EMPTY, HttpStatus.BAD_REQUEST, "Your cart is empty");
    }
    if (unavailable.length) {
      throw new AppException(
        ErrorCode.CART_CHANGED,
        HttpStatus.CONFLICT,
        "Some items in your cart are no longer available. Review your cart.",
      );
    }
    if (!this.cfg.REFILL_CHECKOUT_ENABLED && lines.some((l) => l.purchaseType === "refill")) {
      throw new AppException(
        ErrorCode.REFILL_CHECKOUT_UNAVAILABLE,
        HttpStatus.BAD_REQUEST,
        "Refill Plan checkout opens soon. Switch Refill items to one-time to order now.",
      );
    }

    const hasRefill = lines.some((l) => l.purchaseType === "refill");
    // Later boxes are charged to a saved card / UPI AutoPay: only those can start a plan.
    if (req.testPayment && !this.payments.testPaymentsAllowed) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        "Test payments are only available in development",
        {
          testPayment: "Not available",
        },
      );
    }
    if (hasRefill && !["card", "upi"].includes(req.paymentMethod)) {
      throw new AppException(
        ErrorCode.REFILL_PAYMENT_METHOD,
        HttpStatus.BAD_REQUEST,
        "Pay with a card or UPI to start a Refill Plan",
        {
          paymentMethod: "Card or UPI for Refill",
        },
      );
    }

    const address = await this.resolveAddress(userId, req);
    // The name is required at checkout; phone sign-ups have none on the profile yet.
    await this.users.fillNameIfMissing(userId, address.name);
    const options = await this.shipping.deliveryOptions(userId, address.pin);
    const option = options.options.find((o) => o.method === req.delivery);
    if (!options.serviceable || !option) {
      throw new AppException(
        ErrorCode.PIN_NOT_SERVICEABLE,
        HttpStatus.BAD_REQUEST,
        !options.serviceable
          ? `We don't deliver to ${address.pin} yet`
          : `${req.delivery === "express" ? "Express" : "Standard"} delivery isn't available for ${address.pin}`,
        { [req.addressId ? "addressId" : "address.pin"]: "Not deliverable" },
      );
    }
    const cod = req.paymentMethod === "cod";
    if (cod && !option.codAvailable) {
      throw new AppException(
        ErrorCode.COD_NOT_ALLOWED,
        HttpStatus.BAD_REQUEST,
        "Cash on delivery isn't available for this order",
        {
          paymentMethod: "Not available",
        },
      );
    }

    const quote = await this.pricing.quote({
      userId,
      lines,
      couponCode,
      strictCoupon: true,
      delivery: req.delivery,
      paymentMethod: cod ? "cod" : "prepaid",
      useStoreCredit: req.useStoreCredit,
    });
    const items = toOrderLines(quote, lines);
    if (hasRefill && quote.totals.total === 0) {
      throw new AppException(
        ErrorCode.REFILL_PAYMENT_METHOD,
        HttpStatus.BAD_REQUEST,
        "A Refill Plan needs a card or UPI payment; use store credit on a one-time order",
        {
          useStoreCredit: "Not with a Refill Plan",
        },
      );
    }
    const confirmNow = cod || quote.totals.total === 0;

    const order = await this.tx.run(async (session) => {
      const created = await this.orders.createPending(session, {
        userId,
        idempotencyKey,
        type: hasRefill ? "refill" : "one_time",
        items,
        totals: {
          mrp: quote.totals.mrp,
          saleOff: quote.totals.saleOff,
          planOff: quote.totals.refillOff + quote.totals.pack3Off,
          couponOff: quote.totals.couponOff,
          delivery: quote.totals.delivery,
          codFee: quote.totals.codFee,
          storeCredit: quote.totals.storeCredit,
          total: quote.totals.total,
          gst: quote.totals.gst,
          refunded: 0,
        },
        coupon: quote.coupon ? { code: quote.coupon.code, discount: quote.coupon.discount } : undefined,
        delivery: {
          method: req.delivery,
          etaFrom: option.etaFrom,
          etaTo: option.etaTo,
          etaLabel: option.etaLabel,
        },
        shippingAddress: {
          name: address.name,
          phone: address.phone,
          line1: address.line1,
          line2: address.line2,
          city: address.city,
          state: address.state,
          pin: address.pin,
        },
        contact: { email: req.contact.email ?? null, phone: req.contact.phone },
        payment: {
          method: quote.totals.total === 0 ? "store_credit" : req.paymentMethod,
          status: confirmNow ? "none" : "created",
          display: cod ? "Cash on delivery" : quote.totals.total === 0 ? "Store credit" : "Online payment",
        },
      });
      await this.inventory.reserve(session, created._id.toString(), stockLines(items));
      await this.outbox.add(session, {
        type: "OrderCreated",
        payload: { orderId: created._id.toString(), userId },
      });
      if (confirmNow) return this.confirm(session, created, { status: "none" });
      return created;
    });

    if (confirmNow) return this.response(order);

    try {
      // A Refill order's payment also registers the token later boxes are charged to.
      const customerId = hasRefill ? await this.payments.customerId(this.who(order)) : null;
      if (hasRefill && !customerId) throw new Error("No Razorpay customer for a Refill order");
      const payment = await this.payments.createFor(order, {
        ...(customerId
          ? { recurring: { customerId, maxAmountPaise: this.cfg.REFILL_MANDATE_MAX_PAISE } }
          : {}),
        test: !!req.testPayment,
      });
      await this.orders.update(null, order._id, { "payment.razorpayOrderId": payment.razorpayOrderId });
      return this.response({
        ...order,
        payment: { ...order.payment, razorpayOrderId: payment.razorpayOrderId },
      });
    } catch (err) {
      // No way to pay: give the stock back and close the order.
      this.logger.error({ err, orderId: order._id.toString() }, "Couldn't create the Razorpay order");
      await this.tx.run(async (session) => {
        await this.inventory.release(session, order._id.toString());
        await this.orders.transition(session, order._id, "cancelled", "Payment couldn't be started");
      });
      throw new AppException(
        ErrorCode.PAYMENT_FAILED,
        HttpStatus.BAD_GATEWAY,
        "We couldn't start the payment. Please try again.",
      );
    }
  }

  /** For the browser to poll after Razorpay closes (04c), and to retry a failed payment. */
  async status(userId: string, orderId: string): Promise<CheckoutStatus> {
    const order = await this.orders.getForUser(userId, orderId);
    const payment = await this.payments.findForOrder(order._id);
    const payable = order.status === "pending_payment" && payment && payment.status !== "captured";
    return {
      orderId: order._id.toString(),
      number: order.number,
      status: order.status,
      paymentStatus: payment?.status ?? order.payment.status,
      failureReason: payment?.status === "failed" ? (payment.errorDescription ?? "Payment failed") : null,
      payment: payable ? await this.payments.session(payment, this.who(order), checkoutMethod(order)) : null,
    };
  }

  /**
   * `payment.captured` / `order.paid` webhook (worker). Idempotent. If the
   * stock hold expired and the stock is gone, the order is cancelled and
   * refunded in full.
   */
  async completePayment(entity: RazorpayPaymentEntity): Promise<void> {
    const order = await this.orders.findByRazorpayOrder(entity.order_id);
    if (!order) {
      this.logger.warn({ razorpayOrderId: entity.order_id }, "Captured payment for an unknown order");
      return;
    }
    if (order.payment.status === "captured") {
      // Cancelled for lack of stock but the refund didn't go through last time: retry it.
      if (order.status === "cancelled") await this.refundCancelled(order, entity);
      return;
    }
    if (entity.amount !== order.totals.total) {
      this.logger.error(
        { orderId: order._id.toString(), paid: entity.amount, due: order.totals.total },
        "Captured amount doesn't match the order",
      );
    }
    try {
      await this.tx.run(async (session) => {
        await this.payments.markCaptured(session, entity);
        await this.confirm(session, order, {
          status: "captured",
          razorpayPaymentId: entity.id,
          display: (await this.payments.findByRazorpayOrder(entity.order_id, session))?.display,
        });
      });
    } catch (err) {
      if (!(err instanceof AppException) || err.code !== ErrorCode.OUT_OF_STOCK) throw err;
      await this.cancelPaidWithoutStock(order, entity);
    }
  }

  /** `payment.failed`: the order stays payable until its stock hold expires. */
  async paymentFailed(entity: RazorpayPaymentEntity): Promise<void> {
    await this.payments.markFailed(entity);
  }

  /** `StockReservationExpired` (worker): an unpaid order whose hold ran out. */
  async expire(orderId: string): Promise<void> {
    const order = await this.orders.get(orderId);
    if (order?.status !== "pending_payment") return;
    await this.tx.run((session) =>
      this.orders.transition(session, orderId, "expired", "Payment not completed in time"),
    );
  }

  /**
   * Inside a transaction: stock committed (re-held if the hold had expired),
   * coupon redeemed, store credit spent, cart emptied, `OrderPaid` written.
   */
  private async confirm(
    session: ClientSession,
    order: OrderRecord,
    payment: { status: "captured" | "none"; razorpayPaymentId?: string; display?: string },
  ): Promise<OrderRecord> {
    const orderId = order._id.toString();
    const userId = order.userId.toString();
    try {
      await this.inventory.commit(session, orderId);
    } catch (err) {
      if (!(err instanceof AppException) || err.code !== ErrorCode.RESERVATION_RELEASED) throw err;
      // Paid after the 15-minute hold: take the stock again if it's still there (else OUT_OF_STOCK).
      await this.inventory.reserve(session, `${orderId}:late`, stockLines(order.items));
      await this.inventory.commit(session, `${orderId}:late`);
    }
    const notes: string[] = [];
    if (order.coupon) {
      try {
        await this.coupons.redeem(session, {
          code: order.coupon.code,
          userId,
          orderId,
          discountPaise: order.coupon.discount,
        });
      } catch (err) {
        // The customer already paid the discounted price: honour it.
        if (!(err instanceof AppException)) throw err;
        notes.push(`Coupon ${order.coupon.code}: ${err.message}`);
      }
    }
    if (order.totals.storeCredit > 0) {
      try {
        await this.storeCredit.debit(session, userId, order.totals.storeCredit, orderId);
      } catch (err) {
        if (!(err instanceof AppException)) throw err;
        notes.push(`Store credit: ${err.message}`);
      }
    }
    // Refill renewals are charged without the customer: their cart isn't involved.
    if (!order.refillBoxId) await this.cart.clear(session, userId);
    const paid = await this.orders.markPaid(session, order._id, payment, notes.join(" · ") || undefined);
    await this.outbox.add(session, { type: "OrderPaid", payload: { orderId, userId } });
    return paid;
  }

  private async cancelPaidWithoutStock(order: OrderRecord, entity: RazorpayPaymentEntity) {
    const orderId = order._id.toString();
    const reason = "Paid after the stock hold expired and the items sold out; refunded in full";
    await this.tx.run(async (session) => {
      await this.payments.markCaptured(session, entity);
      await this.orders.transition(session, order._id, "cancelled", reason, {
        "payment.status": "captured",
        "payment.razorpayPaymentId": entity.id,
      });
      await this.outbox.add(session, {
        type: "OrderCancelled",
        payload: { orderId, userId: order.userId.toString(), reason },
      });
    });
    await this.refundCancelled(order, entity);
  }

  private async refundCancelled(order: OrderRecord, entity: RazorpayPaymentEntity) {
    const payment = await this.payments.findByRazorpayOrder(entity.order_id);
    if (!payment || payment.status === "refunded") return;
    await this.payments.refund(payment._id, entity.amount, "out_of_stock");
    await this.orders.update(null, order._id, {
      "payment.status": "refunded",
      "totals.refunded": entity.amount,
    });
  }

  private async resolveAddress(userId: string, req: ParsedCheckout) {
    if (req.addressId) return this.addresses.getSnapshot(userId, req.addressId);
    const input = req.address!;
    if (req.saveAddress) {
      const saved = await this.addresses.create(userId, { ...input, label: input.label ?? "home" });
      return this.addresses.getSnapshot(userId, saved.id);
    }
    return { ...input, addressId: null, label: input.label ?? "home", location: null, placeId: null };
  }

  private who(order: OrderRecord) {
    return {
      userId: order.userId.toString(),
      name: order.shippingAddress.name,
      email: order.contact.email,
      phone: order.contact.phone,
    };
  }

  private async response(order: OrderRecord): Promise<CheckoutResponse> {
    const payment = order.status === "pending_payment" ? await this.payments.findForOrder(order._id) : null;
    return {
      orderId: order._id.toString(),
      number: order.number,
      status: order.status,
      total: order.totals.total,
      payment: payment ? await this.payments.session(payment, this.who(order), checkoutMethod(order)) : null,
    };
  }
}

/** Razorpay Checkout's method names. */
const checkoutMethod = (order: OrderRecord) =>
  ({ upi: "upi", card: "card", netbanking: "netbanking", wallet: "wallet", emi: "emi" })[
    order.payment.method as string
  ] ?? null;

/** Quote lines → order lines, keeping the cart's Refill frequency. */
function toOrderLines(quote: Quote, lines: CheckoutLine[]): OrderLine[] {
  return quote.lines.map((l, i) => ({
    lineId: `L${i + 1}`,
    productId: l.productId,
    slug: l.slug,
    name: l.picks.length ? l.title.replace(" · 3-pack", "") : l.title,
    title: l.title,
    detail: l.detail,
    purchaseType: l.purchaseType,
    refillFrequencyMonths: lines.find((c) => c.id === l.id)?.refillFrequencyMonths ?? null,
    qty: l.qty,
    pairs: l.pairs,
    picks: l.picks,
    mrp: l.mrp,
    saleOff: l.saleOff,
    planOff: l.planOff,
    couponOff: l.couponOff,
    total: l.total,
    gst: l.gst,
  }));
}
