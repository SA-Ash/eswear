import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { RedisService } from "../../infra/redis/redis.module";

/**
 * Atomic sliding window over a sorted set of request timestamps:
 * drop entries older than the window, count, and only record this request
 * if under the limit. Returns [allowed (1/0), count, oldest timestamp].
 */
const SLIDING_WINDOW = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
local allowed = 0
if count < limit then
  redis.call('ZADD', key, now, ARGV[4])
  count = count + 1
  allowed = 1
end
redis.call('PEXPIRE', key, window)
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
return { allowed, count, oldest[2] or now }
`;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Milliseconds until another request would be allowed (0 if allowed). */
  retryAfterMs: number;
}

@Injectable()
export class RateLimiterService {
  constructor(private readonly redis: RedisService) {}

  async hit(bucket: string, limit: number, windowSec: number): Promise<RateLimitResult> {
    const now = Date.now();
    const windowMs = windowSec * 1000;
    const [allowed, count, oldest] = (await this.redis.client.eval(
      SLIDING_WINDOW,
      1,
      this.redis.key("rl", bucket),
      now,
      windowMs,
      limit,
      `${now}:${randomUUID()}`,
    )) as [number, number, string];
    return {
      allowed: allowed === 1,
      remaining: Math.max(0, limit - count),
      retryAfterMs: allowed === 1 ? 0 : Math.max(0, Number(oldest) + windowMs - now),
    };
  }
}
