import { Global, Inject, Injectable, Logger, Module, type OnApplicationShutdown } from "@nestjs/common";
import IORedis, { type Redis, type RedisOptions } from "ioredis";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";

export const REDIS = Symbol("REDIS");
export const InjectRedis = () => Inject(REDIS);

/** Shared Redis client plus a factory for dedicated connections (BullMQ). */
@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  private readonly extra: Redis[] = [];
  readonly client: Redis;

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {
    this.client = this.create({ maxRetriesPerRequest: 3 });
  }

  /** Prefix for every key we write: `${REDIS_PREFIX}:${...parts}`. */
  key(...parts: string[]): string {
    return [this.cfg.REDIS_PREFIX, ...parts].join(":");
  }

  /** New connection (BullMQ needs its own, with `maxRetriesPerRequest: null`). */
  create(options: RedisOptions = {}): Redis {
    const conn = new IORedis(this.cfg.REDIS_URL, { lazyConnect: false, ...options });
    conn.on("error", (err) => this.logger.warn(`Redis: ${err.message}`));
    this.extra.push(conn);
    return conn;
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled(this.extra.map((c) => c.quit()));
  }
}

@Global()
@Module({
  providers: [
    RedisService,
    { provide: REDIS, inject: [RedisService], useFactory: (r: RedisService) => r.client },
  ],
  exports: [RedisService, REDIS],
})
export class RedisModule {}
