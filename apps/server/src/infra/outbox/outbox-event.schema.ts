import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import type { HydratedDocument } from "mongoose";

export type OutboxStatus = "pending" | "processing" | "done" | "failed";

/** `outbox_events`. Indexes: { status, availableAt } (migration). */
@Schema({ collection: "outbox_events", versionKey: false, timestamps: { createdAt: true, updatedAt: false } })
export class OutboxEventDoc {
  @Prop({ required: true })
  type: string;

  @Prop({ type: Object, required: true })
  payload: Record<string, unknown>;

  @Prop({ required: true, default: "pending" })
  status: OutboxStatus;

  /** Relay dispatch attempts. */
  @Prop({ required: true, default: 0 })
  attempts: number;

  /** Not relayed before this time (claim lease while processing, retry backoff). */
  @Prop({ required: true, default: () => new Date() })
  availableAt: Date;

  @Prop()
  lastError?: string;

  @Prop()
  dispatchedAt?: Date;

  createdAt: Date;
}

export type OutboxEventDocument = HydratedDocument<OutboxEventDoc>;
export const OutboxEventSchema = SchemaFactory.createForClass(OutboxEventDoc);
