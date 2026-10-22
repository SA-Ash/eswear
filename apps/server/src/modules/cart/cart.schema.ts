import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";
import type { PurchaseType } from "@eswear/shared";

@Schema({ timestamps: false })
export class CartItem {
  _id: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  productId: Types.ObjectId;

  @Prop({ required: true })
  purchaseType: PurchaseType;

  /** Refill only. */
  @Prop()
  refillFrequencyMonths?: number;

  @Prop({ required: true, min: 1 })
  qty: number;

  /** 1 SKU, or 3 for a mixed-colour 3-pack / 3-pair Refill box. */
  @Prop({ type: [{ sku: String, _id: false }], required: true })
  picks: { sku: string }[];

  @Prop({ default: () => new Date() })
  addedAt: Date;
}
export const CartItemSchema = SchemaFactory.createForClass(CartItem);

/**
 * `carts`: one per user (index: userId unique). Never stores prices; the
 * quote is computed on every read and checkout re-quotes.
 */
@Schema({ collection: "carts", versionKey: false, timestamps: { createdAt: false, updatedAt: true } })
export class CartDoc {
  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ type: [CartItemSchema], default: [] })
  items: Types.DocumentArray<CartItem>;

  @Prop()
  couponCode?: string;

  updatedAt: Date;
}
export type CartRecord = Omit<CartDoc, "items"> & { _id: Types.ObjectId; items: CartItem[] };
export const CartDocSchema = SchemaFactory.createForClass(CartDoc);

/** `wishlist_items`. Indexes: { userId, sku } unique · { sku, notifyOnRestock }. */
@Schema({ collection: "wishlist_items", versionKey: false })
export class WishlistItemDoc {
  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  productId: Types.ObjectId;

  @Prop({ required: true })
  sku: string;

  /** "Notify me" on an out-of-stock item (back-in-stock, T19). */
  @Prop({ default: false })
  notifyOnRestock: boolean;

  @Prop({ default: () => new Date() })
  addedAt: Date;
}
export type WishlistItemRecord = WishlistItemDoc & { _id: Types.ObjectId };
export const WishlistItemDocSchema = SchemaFactory.createForClass(WishlistItemDoc);

/** `wishlist_shares`: one read-only share link per user. Index: token unique, userId unique. */
@Schema({
  collection: "wishlist_shares",
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class WishlistShare {
  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  token: string;
}
export const WishlistShareSchema = SchemaFactory.createForClass(WishlistShare);
