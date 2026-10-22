import { applyDecorators, SetMetadata, UseInterceptors } from "@nestjs/common";
import { ApiHeader } from "@nestjs/swagger";
import { IdempotencyInterceptor } from "./idempotency.interceptor";

export const IDEMPOTENCY_HEADER = "idempotency-key";
export const IDEMPOTENT = Symbol("IDEMPOTENT");

/**
 * Requires an `Idempotency-Key` header. The first successful response is
 * stored for 24 h and replayed for repeats of the same key + body (header
 * `Idempotent-Replayed: true`). Use on anything that charges money or
 * creates orders.
 */
export const Idempotent = () =>
  applyDecorators(
    SetMetadata(IDEMPOTENT, true),
    UseInterceptors(IdempotencyInterceptor),
    ApiHeader({
      name: "Idempotency-Key",
      required: true,
      description: "Unique per user action (e.g. a UUID)",
    }),
  );
