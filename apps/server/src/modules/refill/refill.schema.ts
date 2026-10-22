import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";
import type { RefillBoxStatus, RefillPlanStatus } from "@eswear/shared";

/** One pair. */
export interface RefillPair {
  sku: string;
}

export interface PlanAddress {
  addressId: string | null;
  name: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  pin: string;
}

/**
 * `refill_plans`: one live plan per user. `items` is the template every future
 * box copies when it locks. Indexes: { userId, status } · userId unique where
 * status ≠ cancelled.
 */
@Schema({ collection: "refill_plans", versionKey: false, timestamps: true })
export class RefillPlanDoc {
  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  status: RefillPlanStatus;

  @Prop({ required: true })
  frequencyMonths: 2 | 3 | 4 | 6;

  @Prop({ type: [{ sku: String, _id: false }], required: true })
  items: RefillPair[];

  @Prop({ type: Object, required: true })
  shippingAddress: PlanAddress;

  @Prop({ type: Types.ObjectId })
  mandateId?: Types.ObjectId;

  /** Order that started the plan. */
  @Prop({ type: Types.ObjectId })
  firstOrderId?: Types.ObjectId;

  @Prop({ required: true })
  memberSince: Date;

  @Prop()
  pausedUntil?: Date;

  @Prop()
  cancelledAt?: Date;

  @Prop()
  cancelReason?: string;

  @Prop()
  cancelComment?: string;

  @Prop({ type: Object, default: () => ({ boxesDelivered: 0, savedPaise: 0 }) })
  stats: { boxesDelivered: number; savedPaise: number };

  createdAt: Date;
  updatedAt: Date;
}
export type RefillPlanRecord = RefillPlanDoc & { _id: Types.ObjectId };
export const RefillPlanDocSchema = SchemaFactory.createForClass(RefillPlanDoc);

/**
 * `refill_boxes`. State changes only through RefillService.transitionBox.
 * Indexes: { status, locksAt } · { status, scheduledFor } · { planId, scheduledFor } · orderId sparse.
 */
@Schema({ collection: "refill_boxes", versionKey: false, timestamps: true })
export class RefillBoxDoc {
  @Prop({ type: Types.ObjectId, required: true })
  planId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  /** Ship date (06:00 IST that day). */
  @Prop({ required: true })
  scheduledFor: Date;

  /** No more edits from here (00:00 IST, 3 days before). */
  @Prop({ required: true })
  locksAt: Date;

  @Prop({ required: true })
  status: RefillBoxStatus;

  /** Snapshot taken when the box locks (or from the order that shipped it). */
  @Prop({ type: [{ sku: String, _id: false }] })
  items?: RefillPair[];

  @Prop()
  skipReason?: string;

  /** Original date, when the customer delayed it. */
  @Prop()
  delayedFrom?: Date;

  @Prop({ default: 0 })
  chargeAttempts: number;

  /** Next retry of a failed charge (T16). */
  @Prop()
  nextChargeAt?: Date;

  @Prop()
  lastChargeError?: string;

  @Prop({ type: Types.ObjectId })
  orderId?: Types.ObjectId;

  /** 5-day reminder sent (T16). */
  @Prop()
  reminderSentAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}
export type RefillBoxRecord = RefillBoxDoc & { _id: Types.ObjectId };
export const RefillBoxDocSchema = SchemaFactory.createForClass(RefillBoxDoc);

/**
 * `mandates`: what T16 needs to charge without the customer (Razorpay
 * customer + recurring token). Indexes: { userId } · planId.
 */
@Schema({ collection: "mandates", versionKey: false, timestamps: true })
export class MandateDoc {
  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  planId: Types.ObjectId;

  @Prop({ required: true })
  type: "upi_autopay" | "card_emandate";

  @Prop({ required: true })
  razorpayCustomerId: string;

  @Prop({ required: true })
  razorpayTokenId: string;

  @Prop({ required: true })
  maxAmountPaise: number;

  /** "UPI · name@okhdfc", "Visa •••• 4821". */
  @Prop({ required: true })
  display: string;

  @Prop({ required: true })
  status: "pending" | "active" | "paused" | "cancelled" | "failed";
}
export type MandateRecord = MandateDoc & { _id: Types.ObjectId };
export const MandateDocSchema = SchemaFactory.createForClass(MandateDoc);
