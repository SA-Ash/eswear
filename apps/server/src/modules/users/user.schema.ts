import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { type HydratedDocument, Types } from "mongoose";
import type { NotificationPrefs } from "@eswear/shared";

@Schema({ _id: false })
export class Fit {
  @Prop({ type: String })
  size?: "XS" | "S" | "M" | "L" | "XL" | "XXL" | null;

  @Prop({ type: Number })
  inseam?: 3 | 5 | 7 | null;

  @Prop({ type: String })
  phoneCarry?: "left" | "right_front" | "back" | null;
}

@Schema({ _id: false })
export class GeoPoint {
  @Prop({ required: true })
  lat: number;

  @Prop({ required: true })
  lng: number;
}

/** Embedded in users (max 10). Orders copy it via AddressesService.getSnapshot. */
@Schema({ timestamps: false })
export class UserAddress {
  _id: Types.ObjectId;

  @Prop({ required: true })
  label: "home" | "work" | "other";

  @Prop({ required: true })
  name: string;

  /** E.164. */
  @Prop({ required: true })
  phone: string;

  /** Flat, house no., building. */
  @Prop({ required: true })
  line1: string;

  /** Area, street, landmark. */
  @Prop({ required: true })
  line2: string;

  @Prop({ required: true })
  city: string;

  @Prop({ required: true })
  state: string;

  @Prop({ required: true })
  pin: string;

  @Prop({ type: GeoPoint })
  location?: GeoPoint;

  @Prop()
  placeId?: string;

  @Prop({ default: false })
  isDefault: boolean;
}
export const UserAddressSchema = SchemaFactory.createForClass(UserAddress);

/**
 * `users` (owned by the users module; other modules go through UsersService /
 * AddressesService). Indexes (migration): email / phone / googleId unique where present.
 * Optional identity fields are omitted (never null) so the partial unique indexes hold.
 */
@Schema({ collection: "users", versionKey: false, timestamps: true })
export class User {
  /** Lower-cased. */
  @Prop()
  email?: string;

  @Prop()
  emailVerifiedAt?: Date;

  /** E.164, e.g. +919876543210. */
  @Prop()
  phone?: string;

  @Prop()
  phoneVerifiedAt?: Date;

  /** scrypt hash (`scrypt$N$r$p$salt$hash`); absent for Google-only accounts. */
  @Prop()
  passwordHash?: string;

  @Prop()
  googleId?: string;

  @Prop({ default: "" })
  firstName: string;

  @Prop({ default: "" })
  lastName: string;

  /** `YYYY-MM-DD`. */
  @Prop()
  dob?: string;

  /** Processed avatar (256×256 WebP) in storage. */
  @Prop()
  avatarKey?: string;

  @Prop({ type: Fit, default: () => ({}) })
  fit: Fit;

  @Prop({ type: Object, default: () => ({ refillReminders: true, backInStock: true, journal: false }) })
  notificationPrefs: NotificationPrefs;

  @Prop({ type: [UserAddressSchema], default: [] })
  addresses: Types.DocumentArray<UserAddress>;

  @Prop({ type: [Types.ObjectId], default: [] })
  savedTipIds: Types.ObjectId[];

  /** Cached balance; `store_credit_entries` is the source of truth (T09). */
  @Prop({ default: 0 })
  storeCreditPaise: number;

  @Prop()
  marketingConsentAt?: Date;

  /** Razorpay customer (saved cards / UPI live at Razorpay, never here). */
  @Prop()
  razorpayCustomerId?: string;

  /** Account deleted (DPDP, T20): personal fields erased; every lookup treats the user as gone. */
  @Prop()
  deletedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);
