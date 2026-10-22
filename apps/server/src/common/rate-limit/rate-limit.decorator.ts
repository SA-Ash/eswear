import { SetMetadata } from "@nestjs/common";

export interface RateLimitRule {
  /** What to count by: client IP, signed-in user (falls back to IP), or a body field like `body.phone`. */
  key: "ip" | "user" | `body.${string}`;
  limit: number;
  windowSec: number;
  /** Bucket name; defaults to `Controller.method`. Share a name to share a budget across routes. */
  name?: string;
}

export const RATE_LIMIT = Symbol("RATE_LIMIT");

/**
 * Sliding-window rate limit (Redis). Several rules may apply at once:
 *
 *   @RateLimit(
 *     { key: "body.phone", limit: 3, windowSec: 600 },
 *     { key: "ip", limit: 10, windowSec: 3600 },
 *   )
 *
 * Over the limit → 429 `RATE_LIMITED` with a `Retry-After` header.
 * Use on anything that sends messages or checks credentials.
 */
export const RateLimit = (...rules: RateLimitRule[]) => SetMetadata(RATE_LIMIT, rules);
