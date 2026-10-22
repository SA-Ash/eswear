import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import type { Connection } from "mongoose";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RedisService } from "../redis/redis.module";
import { AlertsService } from "./alerts.service";
import { checkReadiness } from "./readiness";

/** Consecutive failed checks (one a minute) before alerting. */
export const READY_FAILURES_BEFORE_ALERT = 3;

/**
 * Worker only: checks Mongo/Redis (and READY_CHECK_URL, e.g. the API's
 * /ready) every minute. A plain timer, not a BullMQ cron, so it still runs
 * when Redis is the thing that's down. Off in tests (they call `check()`).
 */
@Injectable()
export class ReadinessMonitor implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger("Readiness");
  private timer?: NodeJS.Timeout;
  private failures = 0;

  constructor(
    @InjectConnection() private readonly mongo: Connection,
    private readonly redis: RedisService,
    private readonly alerts: AlertsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.cfg.isTest) return;
    this.timer = setInterval(() => void this.check(), 60_000);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One check; resolves to the problems found (empty when healthy). */
  async check(): Promise<string[]> {
    const problems: string[] = [];
    const { checks } = await checkReadiness(this.mongo, this.redis);
    for (const [name, state] of Object.entries(checks))
      if (state === "down") problems.push(`${name} unreachable`);
    if (this.cfg.READY_CHECK_URL) {
      try {
        const res = await fetch(this.cfg.READY_CHECK_URL, { signal: AbortSignal.timeout(5000) });
        if (!res.ok) problems.push(`${this.cfg.READY_CHECK_URL} answered ${res.status}`);
      } catch (err) {
        problems.push(`${this.cfg.READY_CHECK_URL} unreachable (${(err as Error).message})`);
      }
    }
    if (!problems.length) {
      if (this.failures >= READY_FAILURES_BEFORE_ALERT) this.logger.log("Readiness recovered");
      this.failures = 0;
      return problems;
    }
    this.failures++;
    this.logger.warn(`Readiness check failed (${this.failures} in a row): ${problems.join("; ")}`);
    if (this.failures >= READY_FAILURES_BEFORE_ALERT) {
      await this.alerts.alert({
        key: "ready.failing",
        severity: "critical",
        title: "Readiness checks failing",
        detail: `${this.failures} checks in a row: ${problems.join("; ")}`,
      });
    }
    return problems;
  }
}
