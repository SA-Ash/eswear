import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type ClientSession, mongo, type Model, Types } from "mongoose";
import { ErrorCode, formatINR, paise } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { Coupon, CouponGrant, CouponRedemption, type CouponRecord } from "./coupon.schema";
import { ORDER_HISTORY, type OrderHistory } from "./order-history";
import { roundRupees } from "./pricing.engine";

export const WELCOME_COUPON = "WELCOME10";

export interface CouponContext {
  userId?: string;
  /** Items total after sale and plan discounts (minimum order checks this). */
  itemsPaise: number;
  /** The same, without Refill lines (base for coupons that exclude Refill). */
  nonRefillPaise: number;
  at?: Date;
}

export interface CouponResult {
  coupon: CouponRecord;
  code: string;
  label: string;
  /** Whole rupees. */
  discountPaise: number;
  /** Refill lines get no share of the discount. */
  excludesRefill: boolean;
}

/** Coupon rules. Validation is read-only; `redeem` runs inside the payment transaction (T12). */
@Injectable()
export class CouponsService {
  constructor(
    @InjectModel(Coupon.name) private readonly coupons: Model<Coupon>,
    @InjectModel(CouponRedemption.name) private readonly redemptions: Model<CouponRedemption>,
    @InjectModel(CouponGrant.name) private readonly grants: Model<CouponGrant>,
    @Inject(ORDER_HISTORY) private readonly orders: OrderHistory,
  ) {}

  /** Throws COUPON_INVALID (no such code / not running) or COUPON_NOT_APPLICABLE (rules not met). */
  async validate(rawCode: string, ctx: CouponContext): Promise<CouponResult> {
    const code = rawCode.trim().toUpperCase();
    const at = ctx.at ?? new Date();
    const coupon = await this.coupons.findOne({ code, active: true }).lean<CouponRecord>();
    if (!coupon || (coupon.startsAt && coupon.startsAt > at) || (coupon.endsAt && coupon.endsAt <= at)) {
      throw invalid(`${code} isn't a valid code`);
    }
    if (coupon.usageLimit !== undefined && coupon.usedCount >= coupon.usageLimit)
      throw notApplicable(`${code} has been fully used`);

    const needsUser = coupon.requiresGrant || coupon.firstOrderOnly || coupon.perUserLimit > 0;
    if (needsUser && !ctx.userId) throw notApplicable(`Log in to use ${code}`);
    if (ctx.userId) {
      const userId = new Types.ObjectId(ctx.userId);
      if (coupon.requiresGrant && !(await this.grants.exists({ couponId: coupon._id, userId }))) {
        throw notApplicable(`${code} isn't available on your account`);
      }
      if (coupon.firstOrderOnly && (await this.orders.placedOrderCount(ctx.userId)) > 0) {
        throw notApplicable(`${code} is for your first order only`);
      }
      if (coupon.perUserLimit > 0) {
        const used = await this.redemptions.countDocuments({ couponId: coupon._id, userId });
        if (used >= coupon.perUserLimit) throw notApplicable(`You've already used ${code}`);
      }
    }
    if (coupon.minOrderPaise && ctx.itemsPaise < coupon.minOrderPaise) {
      throw notApplicable(
        `Add ${formatINR(paise(coupon.minOrderPaise - ctx.itemsPaise))} more to use ${code}`,
      );
    }
    const eligible = coupon.excludesRefill ? ctx.nonRefillPaise : ctx.itemsPaise;
    if (eligible <= 0) {
      throw notApplicable(
        coupon.excludesRefill
          ? `${code} doesn't apply to Refill Plan items`
          : `${code} doesn't apply to this cart`,
      );
    }

    let discount = coupon.type === "percent" ? roundRupees(eligible * coupon.value, 100) : coupon.value;
    if (coupon.maxDiscountPaise) discount = Math.min(discount, coupon.maxDiscountPaise);
    discount = Math.min(discount, eligible);
    return {
      coupon,
      code,
      label: coupon.label ?? defaultLabel(coupon),
      discountPaise: discount,
      excludesRefill: coupon.excludesRefill,
    };
  }

  /**
   * Records the use inside the payment transaction. Idempotent per order;
   * enforces the global and per-user limits atomically.
   */
  async redeem(
    session: ClientSession,
    input: { code: string; userId: string; orderId: string; discountPaise: number },
  ): Promise<void> {
    const code = input.code.toUpperCase();
    const coupon = await this.coupons.findOne({ code }).session(session).lean<CouponRecord>();
    if (!coupon) throw invalid(`${code} isn't a valid code`);
    if (await this.redemptions.exists({ couponId: coupon._id, orderId: input.orderId }).session(session))
      return;

    const userId = new Types.ObjectId(input.userId);
    if (coupon.perUserLimit > 0) {
      const used = await this.redemptions.countDocuments({ couponId: coupon._id, userId }).session(session);
      if (used >= coupon.perUserLimit) throw notApplicable(`You've already used ${code}`);
    }
    const limit = coupon.usageLimit === undefined ? {} : { usedCount: { $lt: coupon.usageLimit } };
    const bumped = await this.coupons.updateOne(
      { _id: coupon._id, ...limit },
      { $inc: { usedCount: 1 } },
      { session },
    );
    if (bumped.modifiedCount === 0) throw notApplicable(`${code} has been fully used`);
    try {
      await this.redemptions.create(
        [{ couponId: coupon._id, userId, orderId: input.orderId, discountPaise: input.discountPaise }],
        { session },
      );
    } catch (err) {
      if (!(err instanceof mongo.MongoServerError && err.code === 11000)) throw err;
    }
  }

  /** Gives a user a `requiresGrant` coupon (idempotent). */
  async grant(code: string, userId: string, reason: string): Promise<boolean> {
    const coupon = await this.coupons.findOne({ code: code.toUpperCase() }, { _id: 1 }).lean<CouponRecord>();
    if (!coupon) return false;
    await this.grants.updateOne(
      { couponId: coupon._id, userId: new Types.ObjectId(userId) },
      { $setOnInsert: { reason } },
      { upsert: true },
    );
    return true;
  }
}

function defaultLabel(c: CouponRecord): string {
  return c.type === "percent" ? `${c.value}% off` : `${formatINR(paise(c.value))} off`;
}

const invalid = (message: string) =>
  new AppException(ErrorCode.COUPON_INVALID, HttpStatus.BAD_REQUEST, message, { couponCode: message });
const notApplicable = (message: string) =>
  new AppException(ErrorCode.COUPON_NOT_APPLICABLE, HttpStatus.BAD_REQUEST, message, { couponCode: message });

/** Coupons the seed creates (decisions.md §1.4). */
export const SEED_COUPONS: Partial<Coupon>[] = [
  {
    code: "SHIELD10",
    type: "percent",
    value: 10,
    label: "10% off",
    firstOrderOnly: false,
    perUserLimit: 0,
    excludesRefill: false,
    requiresGrant: false,
    active: true,
  },
  {
    code: WELCOME_COUPON,
    type: "percent",
    value: 10,
    label: "10% off your first order",
    firstOrderOnly: true,
    perUserLimit: 1,
    excludesRefill: false,
    requiresGrant: true,
    active: true,
  },
];

/** Creates the seed coupons if missing (never changes existing ones, e.g. their usage counts). */
export async function seedCoupons(coupons: Model<Coupon>): Promise<number> {
  let created = 0;
  for (const c of SEED_COUPONS) {
    const r = await coupons.updateOne(
      { code: c.code },
      { $setOnInsert: { ...c, usedCount: 0 } },
      { upsert: true },
    );
    created += r.upsertedCount;
  }
  return created;
}
