import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";
import type { ReturnStatus } from "@eswear/shared";

export interface ReturnItem {
  lineId: string;
  sku: string;
  qty: number;
  title: string;
  /** This item's share of what was paid (line total incl. coupon share, per unit × qty). */
  refundPaise: number;
}

/**
 * `returns`: the 60-night wear trial. Indexes: number unique ·
 * { userId, createdAt: -1 } · orderId · pickup.awb sparse.
 */
@Schema({ collection: "returns", versionKey: false, timestamps: true })
export class ReturnDoc {
  /** "RT-10001". */
  @Prop({ required: true })
  number: string;

  @Prop({ type: Types.ObjectId, required: true })
  orderId: Types.ObjectId;

  @Prop({ required: true })
  orderNumber: string;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ type: [Object], required: true })
  items: ReturnItem[];

  @Prop({ required: true })
  reason: string;

  @Prop()
  comment?: string;

  @Prop({ required: true })
  refundTo: "original" | "store_credit";

  @Prop({ required: true })
  status: ReturnStatus;

  @Prop({ type: Object })
  pickup?: { shipmentId?: string; awb: string | null; courier: string | null; status?: string };

  @Prop({ type: Object })
  refund?: {
    to: "original" | "store_credit";
    amount: number;
    status: "pending" | "processed" | "failed";
    creditNote: string | null;
    razorpayRefundId?: string;
  };

  /** Set when received: unworn items go back on sale (decisions §3). */
  @Prop()
  resellable?: boolean;

  @Prop()
  receivedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}
export type ReturnRecord = ReturnDoc & { _id: Types.ObjectId };
export const ReturnDocSchema = SchemaFactory.createForClass(ReturnDoc);
