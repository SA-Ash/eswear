import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";

export interface RefundEntry {
  razorpayRefundId: string;
  amountPaise: number;
  status: "pending" | "processed" | "failed";
  reason: string;
  returnId?: string;
  at: Date;
}

/**
 * `payments`: one per Razorpay order. Indexes: razorpayOrderId unique ·
 * razorpayPaymentId unique sparse · orderId.
 */
@Schema({ collection: "payments", versionKey: false, timestamps: true })
export class PaymentDoc {
  @Prop({ type: Types.ObjectId })
  orderId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  provider: "razorpay" | "mock";

  @Prop({ required: true })
  razorpayOrderId: string;

  /** `order` (checkout), `mandate` (₹1 to register a new Refill payment method), `refill` (a box charge). */
  @Prop({ default: "order" })
  purpose: "order" | "mandate" | "refill";

  /** Refill plan this payment belongs to (mandate registrations, box charges). */
  @Prop({ type: Types.ObjectId })
  planId?: Types.ObjectId;

  /** The payment registers a recurring token. */
  @Prop({ default: false })
  recurring: boolean;

  /** Token for later charges (from the captured payment). */
  @Prop()
  razorpayTokenId?: string;

  @Prop()
  razorpayPaymentId?: string;

  @Prop({ required: true })
  amountPaise: number;

  /** upi | card | netbanking | wallet | emi … as Razorpay reports it. */
  @Prop()
  method?: string;

  @Prop({ required: true })
  status: "created" | "authorized" | "captured" | "failed" | "refunded" | "partially_refunded";

  /** "UPI · name@okhdfc", "Visa •••• 4821". */
  @Prop()
  display?: string;

  @Prop({ type: [Object], default: [] })
  refunds: RefundEntry[];

  @Prop()
  errorCode?: string;

  @Prop()
  errorDescription?: string;

  createdAt: Date;
  updatedAt: Date;
}
export type PaymentRecord = PaymentDoc & { _id: Types.ObjectId };
export const PaymentDocSchema = SchemaFactory.createForClass(PaymentDoc);
