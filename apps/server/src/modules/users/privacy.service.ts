import { Injectable, Logger } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { type Connection, Types } from "mongoose";
import { ErrorCode } from "@eswear/shared";
import { AppException, HttpStatus } from "../../common/errors/app.exception";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { StorageService } from "../../infra/storage/storage.types";
import { verifyPassword } from "../auth/password";
import { SessionsService } from "../auth/sessions.service";
import { NotificationsService } from "../notifications/notifications.service";
import { RefillService } from "../refill/refill.service";

/** Orders still on their way: deletion waits until they're delivered or cancelled. */
const IN_PROGRESS_ORDERS = ["paid", "processing", "shipped", "out_for_delivery"];
/** Returns not yet refunded or rejected. */
const OPEN_RETURNS = ["requested", "pickup_scheduled", "received"];

/** Never in an export: internal ids, payment-provider refs, secrets, storage keys. */
const INTERNAL_KEYS = new Set([
  "_id",
  "userId",
  "productId",
  "planId",
  "mandateId",
  "firstOrderId",
  "refillPlanId",
  "refillBoxId",
  "orderId",
  "reviewId",
  "lineId",
  "addressId",
  "placeId",
  "idempotencyKey",
  "razorpayOrderId",
  "razorpayPaymentId",
  "razorpayTokenId",
  "razorpayCustomerId",
  "shipmentId",
  "passwordHash",
  "tokenHash",
  "token",
  "key",
  "fileKey",
  "avatarKey",
  "savedTipIds",
]);

type Doc = Record<string, unknown>;

/**
 * DPDP Act basics (T20): a copy of everything we hold about a user
 * (`GET /me/export`) and account deletion (`DELETE /me`). Reads collections
 * directly so one place sees all of them.
 */
@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(
    @InjectConnection() private readonly db: Connection,
    private readonly tx: MongoTx,
    private readonly refill: RefillService,
    private readonly sessions: SessionsService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  private col(name: string) {
    return this.db.collection<Doc>(name);
  }

  async export(userId: string): Promise<Doc> {
    const uid = new Types.ObjectId(userId);
    const user = await this.col("users").findOne({ _id: uid, deletedAt: { $exists: false } });
    if (!user) throw new AppException(ErrorCode.UNAUTHORIZED, HttpStatus.UNAUTHORIZED, "Please log in again");
    const email = typeof user.email === "string" ? user.email : null;
    const mine = { userId: uid };
    const all = (name: string, filter: Doc = mine) => this.col(name).find(filter).sort({ _id: 1 }).toArray();

    const [orders, returns, reviews, wishlist, cart, plans, boxes, credit, tips, newsletter, contact] =
      await Promise.all([
        all("orders"),
        all("returns"),
        all("reviews"),
        all("wishlist_items"),
        this.col("carts").findOne(mine),
        all("refill_plans"),
        all("refill_boxes"),
        all("store_credit_entries"),
        all("tips", { _id: { $in: (user.savedTipIds as Types.ObjectId[] | undefined) ?? [] } }),
        email ? this.col("newsletter_subscribers").findOne({ email }) : null,
        all("contact_messages", { $or: [mine, ...(email ? [{ email }] : [])] }),
      ]);

    return clean({
      exportedAt: new Date(),
      about:
        "Everything SWEAR holds about your account. Card and UPI details are held by Razorpay, never by us.",
      account: {
        firstName: user.firstName,
        lastName: user.lastName,
        email,
        emailVerifiedAt: user.emailVerifiedAt,
        phone: user.phone,
        phoneVerifiedAt: user.phoneVerifiedAt,
        dob: user.dob,
        hasPassword: !!user.passwordHash,
        googleLinked: !!user.googleId,
        fit: user.fit,
        createdAt: user.createdAt,
      },
      consent: { notificationPrefs: user.notificationPrefs, marketingConsentAt: user.marketingConsentAt },
      addresses: user.addresses,
      orders: orders.map((o) => ({
        id: String(o._id),
        ...pick(o, [
          "number",
          "type",
          "status",
          "placedAt",
          "deliveredAt",
          "items",
          "totals",
          "coupon",
          "delivery",
          "shippingAddress",
          "contact",
          "payment",
          "shipment",
          "timeline",
          "createdAt",
        ]),
        invoiceNumber: (o.invoice as { number?: string } | undefined)?.number ?? o.invoiceNumber ?? null,
      })),
      returns,
      storeCredit: { balancePaise: user.storeCreditPaise ?? 0, entries: credit },
      reviews: reviews.map((r) => ({ ...r, photos: ((r.photos as unknown[]) ?? []).length })),
      wishlist,
      cart: cart ? { items: cart.items, couponCode: cart.couponCode } : null,
      refillPlans: plans.map((p) => ({
        ...p,
        boxes: boxes.filter((b) => String(b.planId) === String(p._id)),
      })),
      savedTips: tips.map((t) => ({ slug: t.slug, title: t.title })),
      newsletter: newsletter
        ? pick(newsletter, ["email", "source", "consentAt", "unsubscribedAt", "createdAt"])
        : null,
      contactMessages: contact,
    });
  }

  /**
   * Deletes the account: personal data erased, orders and invoices kept for
   * tax with the contact details masked. Refused while an order is on its way
   * or a return is open. Running it again is a no-op. `byStaff`: a super admin
   * removing the account from the admin portal (no customer password needed).
   */
  async delete(userId: string, password: string | undefined, byStaff = false): Promise<void> {
    const uid = new Types.ObjectId(userId);
    const user = await this.col("users").findOne({ _id: uid });
    if (!user || user.deletedAt) return;

    if (user.passwordHash && !byStaff) {
      const ok = password ? await verifyPassword(password, user.passwordHash as string) : false;
      if (!ok) {
        throw new AppException(
          ErrorCode.INVALID_CREDENTIALS,
          HttpStatus.BAD_REQUEST,
          "That password isn't right",
          {
            password: "That password isn't right",
          },
        );
      }
    }
    if (await this.col("orders").countDocuments({ userId: uid, status: { $in: IN_PROGRESS_ORDERS } })) {
      throw blocked(
        "order_in_progress",
        byStaff
          ? "This customer has an order on its way. Delete the account once it's delivered or cancelled."
          : "You have an order on its way. You can delete your account once it's delivered.",
      );
    }
    if (await this.col("returns").countDocuments({ userId: uid, status: { $in: OPEN_RETURNS } })) {
      throw blocked(
        "return_open",
        byStaff
          ? "This customer has an open return. Delete the account once it's refunded or rejected."
          : "You have an open return. You can delete your account once it's refunded.",
      );
    }

    // Outside the transaction: these call Razorpay.
    await this.refill.cancel(userId, "other", "Account deleted").catch((err: unknown) => {
      if (!(err instanceof AppException && err.code === ErrorCode.REFILL_PLAN_NOT_FOUND)) throw err;
    });

    const email = typeof user.email === "string" ? user.email : null;
    const phone = typeof user.phone === "string" ? user.phone : null;
    // Last message to this address; queued with the address, so it still goes out.
    if (email) {
      await this.notifications.send({
        to: { email },
        template: "account.deleted",
        channels: ["email"],
        data: { firstName: (user.firstName as string) ?? "" },
      });
    }

    const now = new Date();
    await this.tx.run(async (session) => {
      const opts = { session };
      await this.col("users").updateOne(
        { _id: uid },
        {
          $set: { deletedAt: now, firstName: "", lastName: "", addresses: [], savedTipIds: [], fit: {} },
          $unset: {
            email: 1,
            emailVerifiedAt: 1,
            phone: 1,
            phoneVerifiedAt: 1,
            passwordHash: 1,
            googleId: 1,
            dob: 1,
            avatarKey: 1,
            marketingConsentAt: 1,
            razorpayCustomerId: 1,
          },
        },
        opts,
      );
      // Invoices (items, GST, billing name and address, numbers) stay for tax; contact details go.
      await this.col("orders").updateMany(
        { userId: uid },
        { $set: { "contact.email": null, "contact.phone": "", "shippingAddress.phone": "" } },
        opts,
      );
      await this.col("refill_plans").updateMany(
        { userId: uid },
        { $set: { "shippingAddress.phone": "" } },
        opts,
      );
      await this.col("wishlist_items").deleteMany({ userId: uid }, opts);
      await this.col("wishlist_shares").deleteMany({ userId: uid }, opts);
      await this.col("carts").deleteMany({ userId: uid }, opts);
      await this.col("reviews").deleteMany({ userId: uid, status: { $ne: "approved" } }, opts);
      await this.col("reviews").updateMany(
        { userId: uid },
        { $set: { "author.displayName": "Former customer", "author.city": "" } },
        opts,
      );
      await this.col("review_votes").deleteMany({ userId: uid }, opts);
      await this.col("review_reports").deleteMany({ userId: uid }, opts);
      if (email) {
        await this.col("newsletter_subscribers").updateOne(
          { email },
          { $set: { unsubscribedAt: now, email: `deleted-${userId}@invalid` } },
          opts,
        );
      }
      await this.col("contact_messages").updateMany(
        { $or: [{ userId: uid }, ...(email ? [{ email }] : [])] },
        { $set: { firstName: "", lastName: "", email: "", phone: "", message: "[deleted]" } },
        opts,
      );
      const to = [email, phone].filter(Boolean);
      await this.col("notification_log").updateMany(
        { $or: [{ userId }, ...(to.length ? [{ to: { $in: to } }] : [])] },
        { $set: { to: "[deleted]" } },
        opts,
      );
    });

    await this.sessions.revokeAll(userId);
    if (typeof user.avatarKey === "string") {
      await this.storage
        .delete(user.avatarKey)
        .catch((err) => this.logger.warn({ err }, "Avatar delete failed"));
    }
    this.logger.log({ userId }, "Account deleted");
  }
}

const blocked = (reason: string, message: string) =>
  new AppException(ErrorCode.ACCOUNT_DELETE_BLOCKED, HttpStatus.CONFLICT, message, { reason });

function pick(d: Doc, keys: string[]): Doc {
  return Object.fromEntries(keys.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
}

/** Dates → ISO, ObjectIds → strings, internal keys dropped (recursively). */
function clean(v: unknown): never {
  if (v instanceof Date) return v.toISOString() as never;
  if (v instanceof Types.ObjectId) return v.toString() as never;
  if (Array.isArray(v)) return v.map(clean) as never;
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Doc)
        .filter(([k, x]) => !INTERNAL_KEYS.has(k) && x !== undefined)
        .map(([k, x]) => [k, clean(x)]),
    ) as never;
  }
  return v as never;
}
