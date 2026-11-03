import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";
import type { CheckoutPaymentMethod, OrderStatus, PaymentStatus, PurchaseType } from "@eswear/shared";

/** A line as priced at checkout (copied from the quote: never re-priced). */
export interface OrderLine {
  lineId: string;
  productId: string;
  slug: string;
  name: string;
  title: string;
  detail: string;
  purchaseType: PurchaseType;
  refillFrequencyMonths?: number | null;
  qty: number;
  pairs: number;
  picks: { sku: string; color: string; colorName: string; size: string; inseam: number | null }[];
  mrp: number;
  saleOff: number;
  planOff: number;
  couponOff: number;
  /** After coupon. */
  total: number;
  gst: { hsn: string; ratePercent: number; taxable: number; tax: number };
}

export interface OrderTotals {
  mrp: number;
  saleOff: number;
  planOff: number;
  couponOff: number;
  delivery: number;
  codFee: number;
  storeCredit: number;
  /** Charged (paise). */
  total: number;
  gst: { taxable: number; tax: number };
  /** Refunded so far (returns, T14). */
  refunded: number;
}

export interface TimelineEntry {
  status: string;
  at: Date;
  note?: string;
}

/**
 * `orders`. State changes only through OrdersService.transition (it checks the
 * allowed moves and appends to `timeline`). Prices, product names and the
 * address are snapshots from checkout.
 * Indexes (migration): number unique · { userId, createdAt: -1 } · { status, createdAt }
 * · payment.razorpayOrderId unique sparse · shipment.awb sparse · { userId, idempotencyKey } unique.
 */
@Schema({ collection: "orders", versionKey: false, timestamps: true })
export class OrderDoc {
  /** "ES-20001". */
  @Prop({ required: true })
  number: string;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true, default: "one_time" })
  type: "one_time" | "refill";

  @Prop({ required: true })
  status: OrderStatus;

  /** Refill renewals (T16): the plan and box this order ships. */
  @Prop({ type: Types.ObjectId })
  refillPlanId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId })
  refillBoxId?: Types.ObjectId;

  @Prop({ type: [Object], required: true })
  items: OrderLine[];

  @Prop({ type: Object, required: true })
  totals: OrderTotals;

  @Prop({ type: Object })
  coupon?: { code: string; discount: number };

  @Prop({ type: Object, required: true })
  delivery: {
    method: "standard" | "express";
    etaFrom: string | null;
    etaTo: string | null;
    etaLabel: string | null;
  };

  @Prop({ type: Object, required: true })
  shippingAddress: {
    name: string;
    phone: string;
    line1: string;
    line2: string;
    city: string;
    state: string;
    pin: string;
  };

  @Prop({ type: Object, required: true })
  contact: { email: string | null; phone: string };

  @Prop({ type: Object, required: true })
  payment: {
    method: CheckoutPaymentMethod | "store_credit";
    status: PaymentStatus;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    display: string;
  };

  @Prop({ type: Object })
  shipment?: {
    shipmentId?: string;
    awb: string | null;
    courier: string | null;
    trackingUrl: string | null;
    status: string | null;
  };

  @Prop({ type: Object })
  invoice?: { number: string; key: string };

  /** Reserved invoice number (kept if PDF generation is retried). */
  @Prop()
  invoiceNumber?: string;

  @Prop({ type: [Object], default: [] })
  timeline: TimelineEntry[];

  @Prop({ required: true })
  idempotencyKey: string;

  /** When it became paid / COD-confirmed. */
  @Prop()
  placedAt?: Date;

  @Prop()
  deliveredAt?: Date;

  /** History imported from another system (admin import), one entry per source. */
  @Prop({ type: [Object], default: undefined })
  imported?: { source: string; importedAt: Date; fields: Record<string, string> }[];

  createdAt: Date;
  updatedAt: Date;
}
export type OrderRecord = OrderDoc & { _id: Types.ObjectId };
export const OrderDocSchema = SchemaFactory.createForClass(OrderDoc);
