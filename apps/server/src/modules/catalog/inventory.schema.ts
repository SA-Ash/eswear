import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";

/**
 * `inventory`: one row per SKU. Invariant: available = onHand − reserved − committedRefill.
 * Only InventoryService changes these numbers. Indexes: sku unique · productId.
 */
@Schema({ collection: "inventory", versionKey: false, timestamps: { createdAt: false, updatedAt: true } })
export class InventoryItem {
  @Prop({ required: true })
  sku: string;

  @Prop({ type: Types.ObjectId, required: true })
  productId: Types.ObjectId;

  /** Physically in the warehouse. */
  @Prop({ default: 0 })
  onHand: number;

  /** Held by unpaid checkouts (stock_reservations). */
  @Prop({ default: 0 })
  reserved: number;

  /** Can be sold now. */
  @Prop({ default: 0 })
  available: number;

  /** Set aside for upcoming Refill boxes (T15). */
  @Prop({ default: 0 })
  committedRefill: number;

  @Prop({ default: 10 })
  lowStockThreshold: number;

  /** Expected restock date while out of stock (T19, "back Nov 6"); cleared on restock. */
  @Prop()
  restockEta?: Date;

  updatedAt: Date;
}
export type InventoryRecord = InventoryItem & { _id: Types.ObjectId };
export const InventoryItemSchema = SchemaFactory.createForClass(InventoryItem);

/** `stock_reservations`: what an unpaid checkout holds. Released by the `reservations.expire` cron. */
@Schema({
  collection: "stock_reservations",
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class StockReservation {
  @Prop({ required: true })
  orderId: string;

  @Prop({ type: [{ sku: String, qty: Number, _id: false }], required: true })
  items: { sku: string; qty: number }[];

  @Prop({ required: true })
  status: "active" | "committed" | "released";

  @Prop({ required: true })
  expiresAt: Date;

  @Prop()
  committedAt?: Date;

  @Prop()
  releasedAt?: Date;

  createdAt: Date;
}
export type StockReservationRecord = StockReservation & { _id: Types.ObjectId };
export const StockReservationSchema = SchemaFactory.createForClass(StockReservation);

export type StockMovementReason = "reserve" | "sale" | "release" | "restock" | "return" | "adjust";

/** `stock_movements`: append-only audit of every stock change. Index: { sku, at: -1 }. */
@Schema({ collection: "stock_movements", versionKey: false })
export class StockMovement {
  @Prop({ required: true })
  sku: string;

  /** Change to `onHand` (sale/restock/return/adjust) or to `available` (reserve/release). */
  @Prop({ required: true })
  delta: number;

  @Prop({ required: true })
  reason: StockMovementReason;

  /** Order id, reservation id or a note (CLI adjustments). */
  @Prop()
  refId?: string;

  @Prop({ default: () => new Date() })
  at: Date;
}
export const StockMovementSchema = SchemaFactory.createForClass(StockMovement);
