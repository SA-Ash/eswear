import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";

export type StoreCreditReason = "refund" | "goodwill" | "redeemed" | "reversal";

/**
 * `store_credit_entries`: the ledger (source of truth); `users.storeCreditPaise`
 * is a cached sum kept in step in the same transaction. Index: { userId, createdAt: -1 }.
 */
@Schema({
  collection: "store_credit_entries",
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class StoreCreditEntry {
  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  /** + credit, − spend. */
  @Prop({ required: true })
  deltaPaise: number;

  @Prop({ required: true })
  reason: StoreCreditReason;

  @Prop()
  orderId?: string;

  @Prop()
  note?: string;

  createdAt: Date;
}
export type StoreCreditEntryRecord = StoreCreditEntry & { _id: Types.ObjectId };
export const StoreCreditEntrySchema = SchemaFactory.createForClass(StoreCreditEntry);
