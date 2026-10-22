import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import type { Channel } from "./notification.types";

/**
 * `notification_log`: one entry per delivery attempt.
 * Indexes (migration): { userId, createdAt: -1 } · createdAt TTL 180 days.
 */
@Schema({
  collection: "notification_log",
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class NotificationLogDoc {
  @Prop()
  userId?: string;

  @Prop({ required: true })
  channel: Channel;

  @Prop({ required: true })
  template: string;

  @Prop({ required: true })
  to: string;

  @Prop({ required: true })
  status: "sent" | "failed";

  @Prop({ required: true })
  provider: string;

  @Prop()
  providerRef?: string;

  @Prop()
  error?: string;

  /** 1-based delivery attempt (BullMQ retries). */
  @Prop({ required: true })
  attempt: number;

  createdAt: Date;
}

export const NotificationLogSchema = SchemaFactory.createForClass(NotificationLogDoc);
