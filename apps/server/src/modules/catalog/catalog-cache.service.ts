import { Injectable, Logger } from "@nestjs/common";
import { RedisService } from "../../infra/redis/redis.module";

/** Cached responses expire on their own after this, even without an event. */
const TTL_SEC = 300;

/**
 * Redis cache for public catalog responses. Keys include a version number;
 * `invalidate()` bumps it, so every cached list/detail is dropped at once
 * (old keys just expire).
 */
@Injectable()
export class CatalogCache {
  private readonly logger = new Logger(CatalogCache.name);

  constructor(private readonly redis: RedisService) {}

  async wrap<T>(name: string, load: () => Promise<T>): Promise<T> {
    let key: string | undefined;
    try {
      const version = (await this.redis.client.get(this.versionKey())) ?? "0";
      key = this.redis.key("cache", "catalog", `v${version}`, name);
      const hit = await this.redis.client.get(key);
      this.count(hit ? "hits" : "misses");
      if (hit) return JSON.parse(hit) as T;
    } catch (err) {
      this.logger.warn(`Catalog cache read failed: ${(err as Error).message}`);
    }
    const value = await load();
    if (key) await this.redis.client.set(key, JSON.stringify(value), "EX", TTL_SEC).catch(() => {});
    return value;
  }

  async invalidate(): Promise<void> {
    await this.redis.client.incr(this.versionKey());
  }

  /** Hit/miss counters since the last reset (`pnpm cache:stats`). */
  async stats(reset = false): Promise<{ hits: number; misses: number; hitRate: number | null }> {
    const [hits, misses] = (await this.redis.client.mget(this.statKey("hits"), this.statKey("misses"))).map(
      Number,
    );
    if (reset) await this.redis.client.del(this.statKey("hits"), this.statKey("misses"));
    const total = (hits || 0) + (misses || 0);
    return { hits: hits || 0, misses: misses || 0, hitRate: total ? (hits || 0) / total : null };
  }

  /** Fire-and-forget: a counter must never slow down or fail a request. */
  private count(kind: "hits" | "misses") {
    this.redis.client.incr(this.statKey(kind)).catch(() => {});
  }

  private statKey(kind: "hits" | "misses") {
    return this.redis.key("stats", "catalog-cache", kind);
  }

  private versionKey() {
    return this.redis.key("cache", "catalog", "version");
  }
}
