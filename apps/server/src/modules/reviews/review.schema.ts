import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";

/**
 * `reviews`: one per customer per product. Indexes: { productId, status,
 * createdAt: -1 } · { productId, status, rating } · { userId, productId } unique · { status, createdAt }.
 */
@Schema({ collection: "reviews", versionKey: false, timestamps: true })
export class ReviewDoc {
  @Prop({ type: Types.ObjectId, required: true })
  productId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  status: "pending" | "approved" | "rejected";

  /** Has a delivered order containing the product. */
  @Prop({ default: false })
  verified: boolean;

  @Prop({ required: true, min: 1, max: 5 })
  rating: number;

  @Prop({ required: true })
  fit: "small" | "true" | "large";

  @Prop({ required: true })
  title: string;

  @Prop({ required: true })
  body: string;

  @Prop({ type: Object, required: true })
  bought: { size: string; inseam: number; color: string };

  /** Processed photos (max 3). */
  @Prop({ type: [{ key: String, width: Number, height: Number, _id: false }], default: [] })
  photos: { key: string; width: number; height: number }[];

  @Prop({ type: Object, required: true })
  author: { displayName: string; city: string };

  @Prop({ default: 0 })
  helpfulCount: number;

  @Prop({ default: 0 })
  reportCount: number;

  @Prop()
  approvedAt?: Date;

  @Prop()
  rejectedReason?: string;

  createdAt: Date;
  updatedAt: Date;
}
export type ReviewRecord = ReviewDoc & { _id: Types.ObjectId };
export const ReviewDocSchema = SchemaFactory.createForClass(ReviewDoc);

/** `review_votes` / `review_reports`: once per user per review (unique { reviewId, userId }). */
@Schema({ collection: "review_votes", versionKey: false, timestamps: { createdAt: true, updatedAt: false } })
export class ReviewVote {
  @Prop({ type: Types.ObjectId, required: true })
  reviewId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;
}
export const ReviewVoteSchema = SchemaFactory.createForClass(ReviewVote);

@Schema({
  collection: "review_reports",
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class ReviewReport {
  @Prop({ type: Types.ObjectId, required: true })
  reviewId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  reason: string;
}
export const ReviewReportSchema = SchemaFactory.createForClass(ReviewReport);
