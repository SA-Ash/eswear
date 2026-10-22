import { createHmac, timingSafeEqual } from "node:crypto";
import { createParamDecorator, type ExecutionContext, HttpStatus } from "@nestjs/common";
import type { Request } from "express";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../errors/app.exception";

/**
 * The exact request bytes, for webhook signature checks (the app is created
 * with `rawBody: true`). `@RawBody() raw: Buffer`.
 */
export const RawBody = createParamDecorator((_: unknown, ctx: ExecutionContext): Buffer => {
  const req = ctx.switchToHttp().getRequest<Request & { rawBody?: Buffer }>();
  if (!req.rawBody) {
    throw new AppException(ErrorCode.BAD_REQUEST, HttpStatus.BAD_REQUEST, "Request body missing");
  }
  return req.rawBody;
});

/** Constant-time check of a hex HMAC-SHA256 signature (Razorpay style). */
export function verifyHmacSha256(
  raw: Buffer | string,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
