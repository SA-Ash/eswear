import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";

/** `courier`: status updates for our own deliveries (dev simulation today). `shiprocket`: old rows only. */
export type WebhookProvider = "razorpay" | "courier" | "shiprocket";

/**
 * `webhook_events`. Indexes (migration): { provider, eventId } unique,
 * receivedAt TTL 180 days.
 */
@Schema({ collection: "webhook_events", versionKey: false })
export class WebhookEventDoc {
  @Prop({ required: true })
  provider: WebhookProvider;

  @Prop({ required: true })
  eventId: string;

  @Prop({ required: true })
  type: string;

  @Prop({ type: Object, required: true })
  payload: Record<string, unknown>;

  @Prop({ required: true, default: () => new Date() })
  receivedAt: Date;

  @Prop()
  processedAt?: Date;
}

export const WebhookEventSchema = SchemaFactory.createForClass(WebhookEventDoc);
