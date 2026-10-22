import { Inject, Injectable, Logger } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { NotificationsService } from "../../modules/notifications/notifications.service";
import { RedisService } from "../redis/redis.module";

export interface Alert {
  /** Throttle key: one alert per key per ALERT_THROTTLE_SEC, e.g. `job.failed:notifications`. */
  key: string;
  title: string;
  detail: string;
  severity?: "warning" | "critical";
  context?: Record<string, unknown>;
}

/** Tests: every alert that passed the throttle (like MemoryInbox for messages). */
export const MemoryAlerts = {
  sent: [] as Alert[],
  reset() {
    this.sent = [];
  },
};

/**
 * Ops alerts (T20): always an error log line; plus a Slack-compatible
 * webhook (ALERT_WEBHOOK_URL) and an email (ALERT_EMAIL) when configured.
 * Throttled per key in Redis (in memory if Redis itself is down), and never
 * throws: alerting must not break the code path that raised it.
 */
@Injectable()
export class AlertsService {
  private readonly logger = new Logger("Alerts");
  /** Fallback throttle while Redis is unreachable. */
  private readonly localUntil = new Map<string, number>();

  constructor(
    private readonly redis: RedisService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Sends unless the same key alerted within the throttle window. Resolves to whether it was sent. */
  async alert(a: Alert): Promise<boolean> {
    try {
      if (!(await this.claim(a.key))) return false;
      const severity = a.severity ?? "warning";
      this.logger.error({ alert: a.key, severity, ...a.context }, `ALERT ${a.title}: ${a.detail}`);
      if (this.cfg.isTest) MemoryAlerts.sent.push({ ...a, severity });
      await Promise.allSettled([this.toWebhook(a, severity), this.toEmail(a, severity)]);
      return true;
    } catch (err) {
      this.logger.error({ err, alert: a.key }, "Could not send alert");
      return false;
    }
  }

  /**
   * Counts an occurrence in a rolling-ish window (fixed window from the first
   * hit) and alerts once the count reaches `threshold`.
   */
  async count(key: string, windowSec: number, threshold: number, alert: Omit<Alert, "key">): Promise<void> {
    try {
      const k = this.redis.key("alert-count", key);
      const n = await this.redis.client.incr(k);
      if (n === 1) await this.redis.client.expire(k, windowSec);
      if (n >= threshold) await this.alert({ ...alert, key, context: { ...alert.context, count: n } });
    } catch (err) {
      this.logger.error({ err, alert: key }, "Could not count alert occurrence");
    }
  }

  /** A webhook failed verification: alerts once ALERT_WEBHOOK_SIGNATURE_FAILURES pile up within 10 minutes. */
  webhookSignatureFailed(provider: "razorpay" | "shiprocket"): Promise<void> {
    return this.count(`webhook.signature:${provider}`, 600, this.cfg.ALERT_WEBHOOK_SIGNATURE_FAILURES, {
      severity: "critical",
      title: `${provider} webhooks failing verification`,
      detail: `Several ${provider} webhooks in 10 minutes had a bad signature or token: a rotated secret, a misconfigured dashboard, or someone probing the endpoint. Runbook: docs/runbooks/failed-payment-webhook.md`,
    });
  }

  private async claim(key: string): Promise<boolean> {
    const ttl = this.cfg.ALERT_THROTTLE_SEC;
    try {
      return (await this.redis.client.set(this.redis.key("alert", key), "1", "EX", ttl, "NX")) === "OK";
    } catch {
      const now = Date.now();
      if ((this.localUntil.get(key) ?? 0) > now) return false;
      this.localUntil.set(key, now + ttl * 1000);
      return true;
    }
  }

  private async toWebhook(a: Alert, severity: string): Promise<void> {
    const url = this.cfg.ALERT_WEBHOOK_URL;
    if (!url) return;
    const icon = severity === "critical" ? ":rotating_light:" : ":warning:";
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `${icon} *[${this.cfg.NODE_ENV}] ${a.title}*\n${a.detail}\n\`${a.key}\``,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Alert webhook HTTP ${res.status}`);
  }

  private async toEmail(a: Alert, severity: "warning" | "critical"): Promise<void> {
    const to = this.cfg.ALERT_EMAIL;
    if (!to) return;
    await this.notifications.send({
      to: { email: to },
      template: "ops.alert",
      channels: ["email"],
      data: { title: a.title, detail: a.detail, severity, key: a.key, environment: this.cfg.NODE_ENV },
    });
  }
}
