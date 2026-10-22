import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";

/**
 * `coupons`. Index: code unique.
 * `requiresGrant`: only users with a `coupon_grants` row may use it (WELCOME10, granted at sign-up).
 */
@Schema({ collection: "coupons", versionKey: false, timestamps: true })
export class Coupon {
  /** Upper-case. */
  @Prop({ required: true })
  code: string;

  @Prop({ required: true })
  type: "percent" | "flat";

  /** Percent (1–100) or paise. */
  @Prop({ required: true })
  value: number;

  @Prop()
  minOrderPaise?: number;

  @Prop()
  maxDiscountPaise?: number;

  @Prop({ default: false })
  firstOrderOnly: boolean;

  /** Uses per customer; 0 = unlimited. */
  @Prop({ default: 0 })
  perUserLimit: number;

  /** Total uses; unset = unlimited. */
  @Prop()
  usageLimit?: number;

  @Prop({ default: 0 })
  usedCount: number;

  /** Refill lines don't count towards (or get) the discount. */
  @Prop({ default: false })
  excludesRefill: boolean;

  @Prop({ default: false })
  requiresGrant: boolean;

  @Prop()
  startsAt?: Date;

  @Prop()
  endsAt?: Date;

  @Prop({ default: true })
  active: boolean;

  /** Shown in the cart, e.g. "10% off your first order". */
  @Prop()
  label?: string;
}
export type CouponRecord = Coupon & { _id: Types.ObjectId };
export const CouponSchema = SchemaFactory.createForClass(Coupon);

/** `coupon_redemptions`. Indexes: { couponId, orderId } unique · { couponId, userId }. */
@Schema({
  collection: "coupon_redemptions",
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class CouponRedemption {
  @Prop({ type: Types.ObjectId, required: true })
  couponId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  orderId: string;

  @Prop({ required: true })
  discountPaise: number;
}
export const CouponRedemptionSchema = SchemaFactory.createForClass(CouponRedemption);

/** `coupon_grants`: who may use a `requiresGrant` coupon. Index: { couponId, userId } unique. */
@Schema({ collection: "coupon_grants", versionKey: false, timestamps: { createdAt: true, updatedAt: false } })
export class CouponGrant {
  @Prop({ type: Types.ObjectId, required: true })
  couponId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  reason: string;
}
export const CouponGrantSchema = SchemaFactory.createForClass(CouponGrant);
