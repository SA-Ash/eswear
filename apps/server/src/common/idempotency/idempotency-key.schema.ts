import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";

/**
 * `idempotency_keys`. Indexes (migration): { userId, key } unique,
 * expiresAt TTL (24 h after creation).
 */
@Schema({ collection: "idempotency_keys", versionKey: false, timestamps: true })
export class IdempotencyKeyDoc {
  /** User id, or `anon:<ip>` before auth exists. */
  @Prop({ required: true })
  userId: string;

  @Prop({ required: true })
  key: string;

  /** `POST /v1/checkout`. */
  @Prop({ required: true })
  route: string;

  /** sha256 of the request body, to reject the same key with a different body. */
  @Prop({ required: true })
  requestHash: string;

  @Prop({ required: true })
  status: "processing" | "completed";

  @Prop({ type: Object })
  response?: { statusCode: number; body: unknown };

  @Prop({ required: true })
  expiresAt: Date;
}

export const IdempotencyKeySchema = SchemaFactory.createForClass(IdempotencyKeyDoc);
