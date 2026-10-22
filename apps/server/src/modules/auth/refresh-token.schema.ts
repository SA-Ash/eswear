import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Types } from "mongoose";

/**
 * `refresh_tokens`: one row per issued refresh token (only its SHA-256 is stored).
 * Tokens rotate on every refresh; all tokens from one login share a `family`,
 * so reuse of a rotated token can revoke the whole login.
 * Indexes (migration): tokenHash unique, userId, family, expiresAt TTL.
 */
@Schema({
  collection: "refresh_tokens",
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class RefreshTokenDoc {
  @Prop({ type: Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  tokenHash: string;

  @Prop({ required: true })
  family: string;

  /** "Keep me logged in": 30-day cookie; otherwise a browser-session cookie. */
  @Prop({ required: true })
  persistent: boolean;

  @Prop()
  userAgent?: string;

  @Prop()
  ip?: string;

  @Prop({ required: true })
  expiresAt: Date;

  @Prop()
  revokedAt?: Date;

  createdAt: Date;
}

export const RefreshTokenSchema = SchemaFactory.createForClass(RefreshTokenDoc);
