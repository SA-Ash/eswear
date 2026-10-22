import { createHash } from "node:crypto";
import {
  type CallHandler,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  type NestInterceptor,
} from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { Request, Response } from "express";
import { mongo, type Model } from "mongoose";
import { from, lastValueFrom, type Observable } from "rxjs";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../errors/app.exception";
import { IdempotencyKeyDoc } from "./idempotency-key.schema";
import { IDEMPOTENCY_HEADER } from "./idempotent.decorator";

const TTL_MS = 24 * 3600 * 1000;
const KEY_FORMAT = /^[A-Za-z0-9_-]{8,128}$/;

/** Stable JSON (sorted keys) so the same body always hashes the same. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(@InjectModel(IdempotencyKeyDoc.name) private readonly keys: Model<IdempotencyKeyDoc>) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return from(this.handle(ctx, next));
  }

  private async handle(ctx: ExecutionContext, next: CallHandler): Promise<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: { id: string } }>();
    const res = ctx.switchToHttp().getResponse<Response>();
    const key = req.header(IDEMPOTENCY_HEADER);
    if (!key || !KEY_FORMAT.test(key)) {
      throw new AppException(
        ErrorCode.IDEMPOTENCY_KEY_REQUIRED,
        HttpStatus.BAD_REQUEST,
        "Send an Idempotency-Key header (8–128 letters, digits, - or _)",
      );
    }
    const userId = req.user?.id ?? `anon:${req.ip}`;
    const route = `${req.method} ${req.baseUrl}${req.route?.path ?? req.path}`;
    const requestHash = createHash("sha256")
      .update(stableStringify(req.body ?? null))
      .digest("hex");

    try {
      await this.keys.create({
        userId,
        key,
        route,
        requestHash,
        status: "processing",
        expiresAt: new Date(Date.now() + TTL_MS),
      });
    } catch (err) {
      if (!(err instanceof mongo.MongoServerError && err.code === 11000)) throw err;
      return this.replay(userId, key, route, requestHash, res);
    }

    try {
      const body = await lastValueFrom(next.handle(), { defaultValue: undefined });
      await this.keys.updateOne(
        { userId, key },
        { $set: { status: "completed", response: { statusCode: res.statusCode, body } } },
      );
      return body;
    } catch (err) {
      // Failed requests aren't cached: release the key so the client can retry.
      await this.keys.deleteOne({ userId, key, status: "processing" });
      throw err;
    }
  }

  private async replay(userId: string, key: string, route: string, requestHash: string, res: Response) {
    const existing = await this.keys.findOne({ userId, key }).lean();
    if (!existing) {
      // Deleted between our insert attempt and now (failed first request): ask to retry.
      throw new AppException(
        ErrorCode.IDEMPOTENCY_IN_PROGRESS,
        HttpStatus.CONFLICT,
        "Please retry the request",
      );
    }
    if (existing.route !== route || existing.requestHash !== requestHash) {
      throw new AppException(
        ErrorCode.IDEMPOTENCY_KEY_REUSED,
        HttpStatus.UNPROCESSABLE_ENTITY,
        "This Idempotency-Key was already used for a different request",
      );
    }
    if (existing.status !== "completed" || !existing.response) {
      throw new AppException(
        ErrorCode.IDEMPOTENCY_IN_PROGRESS,
        HttpStatus.CONFLICT,
        "The original request is still being processed",
      );
    }
    res.status(existing.response.statusCode);
    res.setHeader("Idempotent-Replayed", "true");
    return existing.response.body;
  }
}
