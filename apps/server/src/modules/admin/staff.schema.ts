import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";

/**
 * Portal roles. `admin` runs operations (orders, stock, reviews, customers);
 * `super_admin` also sees money (revenue, amounts, payments, refunds, prices,
 * coupons) and manages staff. Enforced by the API, not just the UI.
 */
/** Lowest to highest: sales < admin < super_admin. */
export const STAFF_ROLES = ["sales", "admin", "super_admin"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** `staff`: admin-portal accounts (email + password), separate from customer accounts. */
@Schema({ collection: "staff", versionKey: false, timestamps: true })
export class Staff {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, enum: STAFF_ROLES })
  role: StaffRole;

  /** scrypt hash (auth/password.ts). */
  @Prop({ required: true })
  passwordHash: string;

  @Prop({ default: true })
  active: boolean;

  /** Bumped on password change / deactivation: older portal sessions stop working. */
  @Prop({ default: 0 })
  sessionVersion: number;

  @Prop()
  lastLoginAt?: Date;

  /**
   * The password is a temporary one (new account, or reset by a super admin).
   * Signing in with it emails a link to set a new one; there's no session until then.
   */
  @Prop({ default: false })
  passwordTemporary: boolean;

  /** Set the first time a link sent to `email` was used (sign-in, set-password or email change). */
  @Prop()
  emailVerifiedAt?: Date;

  @Prop({ type: Types.ObjectId })
  createdBy?: Types.ObjectId;

  createdAt: Date;
  updatedAt: Date;
}
export const StaffSchema = SchemaFactory.createForClass(Staff);
export type StaffRecord = Staff & { _id: Types.ObjectId };

/** `admin_audit`: every change made in the portal (who, what, when). Index: { at: -1 }. */
@Schema({ collection: "admin_audit", versionKey: false })
export class AdminAudit {
  @Prop({ type: Types.ObjectId, required: true })
  staffId: Types.ObjectId;

  @Prop({ required: true })
  staffEmail: string;

  @Prop({ required: true })
  action: string;

  /** What it was done to: an order number, SKU, review id, staff email… */
  @Prop({ default: "" })
  target: string;

  @Prop({ type: Object, default: {} })
  detail: Record<string, unknown>;

  @Prop({ required: true, default: () => new Date() })
  at: Date;
}
export const AdminAuditSchema = SchemaFactory.createForClass(AdminAudit);

export const ACCESS_REQUEST_STATUSES = ["pending", "approved", "declined"] as const;
export type AccessRequestStatus = (typeof ACCESS_REQUEST_STATUSES)[number];

/**
 * `staff_requests`: someone asking for a portal account (from /admin/request-access).
 * A super admin approves (picking the role, which creates the Staff account) or declines.
 * Indexes (migration): { status, createdAt: -1 } · email unique while pending.
 */
@Schema({ collection: "staff_requests", versionKey: false, timestamps: true })
export class StaffAccessRequest {
  @Prop({ required: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: true, trim: true })
  name: string;

  /** What they need it for ("I pack the orders", …). */
  @Prop({ default: "" })
  reason: string;

  @Prop({ required: true, enum: ACCESS_REQUEST_STATUSES, default: "pending" })
  status: AccessRequestStatus;

  /** The role given on approval. */
  @Prop({ enum: STAFF_ROLES })
  role?: StaffRole;

  @Prop({ type: Types.ObjectId })
  decidedBy?: Types.ObjectId;

  @Prop()
  decidedByEmail?: string;

  @Prop()
  decidedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}
export const StaffAccessRequestSchema = SchemaFactory.createForClass(StaffAccessRequest);
export type StaffAccessRequestRecord = StaffAccessRequest & { _id: Types.ObjectId };
