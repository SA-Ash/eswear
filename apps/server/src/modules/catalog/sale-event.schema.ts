import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";

/**
 * `sale_events`: a percentage off MRP for a time window. Empty `productIds`
 * = every product. Overlapping sales: the biggest discount wins.
 * Indexes (migration): { active, startsAt, endsAt }.
 */
@Schema({ collection: "sale_events", versionKey: false, timestamps: true })
export class SaleEvent {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true, min: 1, max: 90 })
  percentOff: number;

  @Prop({ type: [Types.ObjectId], default: [] })
  productIds: Types.ObjectId[];

  @Prop({ required: true })
  startsAt: Date;

  @Prop({ required: true })
  endsAt: Date;

  @Prop({ default: true })
  active: boolean;

  /** Set by the `sales.expire` cron once it refreshed pages for the start / end. */
  @Prop()
  startHandledAt?: Date;

  @Prop()
  endHandledAt?: Date;
}

export type SaleEventRecord = SaleEvent & { _id: Types.ObjectId };
export const SaleEventSchema = SchemaFactory.createForClass(SaleEvent);
