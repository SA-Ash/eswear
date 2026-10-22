import { Logger } from "@nestjs/common";
import type { RedisService } from "../../infra/redis/redis.module";
import { ShippingProviderError } from "./shipping.types";

export interface ShiprocketConfig {
  baseUrl: string;
  email: string;
  password: string;
}

/** Shiprocket tokens last 10 days; refresh a day early. */
const TOKEN_TTL_SEC = 9 * 24 * 3600;
const RETRY_DELAYS_MS = [300, 900];

/**
 * Minimal Shiprocket API client: login token cached in Redis (shared by every
 * process), one re-login on 401, retries on network errors / 429 / 5xx.
 */
export class ShiprocketClient {
  private readonly logger = new Logger(ShiprocketClient.name);

  constructor(
    private readonly cfg: ShiprocketConfig,
    private readonly redis: RedisService,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let token = await this.token();
    let reauthed = false;
    for (let retry = 0; ;) {
      let res: Response;
      try {
        res = await this.fetchImpl(`${this.cfg.baseUrl}${path}`, {
          method,
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(10_000),
        });
      } catch (err) {
        if (retry < RETRY_DELAYS_MS.length) {
          await this.sleep(RETRY_DELAYS_MS[retry++]!);
          continue;
        }
        throw new ShippingProviderError(`Shiprocket unreachable: ${(err as Error).message}`, true);
      }
      // An expired/revoked token: log in again once (doesn't use up a retry).
      if (res.status === 401 && !reauthed) {
        reauthed = true;
        token = await this.token(true);
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && retry < RETRY_DELAYS_MS.length) {
        await this.sleep(RETRY_DELAYS_MS[retry++]!);
        continue;
      }
      const text = await res.text();
      const json = text ? safeJson(text) : {};
      if (!res.ok) {
        const message = (json as { message?: string }).message ?? text.slice(0, 200);
        throw new ShippingProviderError(
          `Shiprocket ${method} ${path}: HTTP ${res.status} ${message}`,
          res.status === 429 || res.status >= 500,
          res.status,
        );
      }
      return json as T;
    }
  }

  private async token(force = false): Promise<string> {
    const key = this.redis.key("shipping", "shiprocket", "token");
    if (!force) {
      const cached = await this.redis.client.get(key);
      if (cached) return cached;
    }
    const res = await this.fetchImpl(`${this.cfg.baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: this.cfg.email, password: this.cfg.password }),
      signal: AbortSignal.timeout(10_000),
    }).catch((err: Error) => {
      throw new ShippingProviderError(`Shiprocket login unreachable: ${err.message}`, true);
    });
    const json = safeJson(await res.text()) as { token?: string; message?: string };
    if (!res.ok || !json.token) {
      throw new ShippingProviderError(
        `Shiprocket login failed: HTTP ${res.status} ${json.message ?? ""}`.trim(),
        res.status >= 500,
        res.status,
      );
    }
    await this.redis.client.set(key, json.token, "EX", TOKEN_TTL_SEC);
    this.logger.log("Shiprocket token refreshed");
    return json.token;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 200) };
  }
}
