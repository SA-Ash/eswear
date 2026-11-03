import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ErrorCode, type OtpPurpose } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { RateLimiterService } from "../../common/rate-limit/rate-limiter.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RedisService } from "../../infra/redis/redis.module";
import { NotificationsService } from "../notifications/notifications.service";
import type { Channel } from "../notifications/notification.types";

export const OTP_TTL_SEC = 10 * 60;
export const OTP_MAX_ATTEMPTS = 3;
/** Per target: 3 sends per 10 minutes (architecture §7.2). */
export const OTP_SENDS_PER_TARGET = 3;
export const OTP_SEND_WINDOW_SEC = 10 * 60;

/** Admin portal codes (email only): sign-in, and both sides of an email change. */
export type StaffOtpPurpose = "staff_login" | "staff_email_current" | "staff_email_new";
type AnyOtpPurpose = OtpPurpose | StaffOtpPurpose;

const TEMPLATE_FOR = {
  signup: "otp.signup",
  reset: "otp.reset",
  contact: "otp.contact",
  login: "otp.login",
  staff_login: "otp.staff_login",
  staff_email_current: "otp.staff_email_current",
  staff_email_new: "otp.staff_email_new",
} as const;

export interface OtpTarget {
  kind: "email" | "phone";
  /** Normalized: lower-cased email or E.164 phone. */
  value: string;
}

/**
 * 6-digit one-time codes in Redis: `otp:{purpose}:{target}` → { hash, attempts },
 * TTL 10 min, 3 attempts. Only an HMAC of the code is stored.
 */
@Injectable()
export class OtpService {
  constructor(
    private readonly redis: RedisService,
    private readonly limiter: RateLimiterService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async send(
    purpose: AnyOtpPurpose,
    target: OtpTarget,
    via: "sms" | "whatsapp" = "sms",
  ): Promise<{ channel: Channel }> {
    // Counted on the normalized target so "98765 43210" and "+919876543210" share a budget.
    const limit = await this.limiter.hit(
      `otp-send:${target.value}`,
      OTP_SENDS_PER_TARGET,
      OTP_SEND_WINDOW_SEC,
    );
    if (!limit.allowed) {
      const wait = Math.ceil(limit.retryAfterMs / 1000);
      throw new AppException(
        ErrorCode.RATE_LIMITED,
        HttpStatus.TOO_MANY_REQUESTS,
        `Too many codes requested. Try again in ${wait} s.`,
      );
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const key = this.key(purpose, target.value);
    await this.redis.client
      .multi()
      .del(key)
      .hset(key, { hash: this.hash(purpose, target.value, code), attempts: 0 })
      .expire(key, OTP_TTL_SEC)
      .exec();

    const channel: Channel = target.kind === "email" ? "email" : via;
    await this.notifications.send({
      to: target.kind === "email" ? { email: target.value } : { phone: target.value },
      template: TEMPLATE_FOR[purpose],
      channels: [channel],
      data: { code, expiresInMinutes: OTP_TTL_SEC / 60 },
      critical: true,
    });
    return { channel };
  }

  /** Consumes the code if right. Wrong: OTP_INVALID (attempts left), then OTP_TOO_MANY_ATTEMPTS. */
  async verify(purpose: AnyOtpPurpose, target: OtpTarget, code: string): Promise<void> {
    const key = this.key(purpose, target.value);
    // Count the attempt atomically before comparing, so parallel guesses can't exceed the limit.
    const [[, attempts], [, hash]] = (await this.redis.client
      .multi()
      .hincrby(key, "attempts", 1)
      .hget(key, "hash")
      .exec()) as [[unknown, number], [unknown, string | null]];
    if (!hash) {
      await this.redis.client.del(key); // hincrby created an empty hash
      const message = "This code has expired. Request a new one.";
      throw new AppException(ErrorCode.OTP_EXPIRED, HttpStatus.BAD_REQUEST, message, { code: message });
    }
    const expected = Buffer.from(hash, "hex");
    const actual = Buffer.from(this.hash(purpose, target.value, code), "hex");
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) {
      await this.redis.client.del(key);
      return;
    }
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await this.redis.client.del(key);
      const message = "Too many wrong attempts. Request a new code.";
      throw new AppException(ErrorCode.OTP_TOO_MANY_ATTEMPTS, HttpStatus.BAD_REQUEST, message, {
        code: message,
      });
    }
    const left = OTP_MAX_ATTEMPTS - attempts;
    const message = `Incorrect code, ${left} ${left === 1 ? "attempt" : "attempts"} left`;
    throw new AppException(ErrorCode.OTP_INVALID, HttpStatus.BAD_REQUEST, message, { code: message });
  }

  private key(purpose: AnyOtpPurpose, target: string) {
    return this.redis.key("otp", purpose, target);
  }

  private hash(purpose: AnyOtpPurpose, target: string, code: string) {
    return createHmac("sha256", this.cfg.JWT_SIGNUP_SECRET)
      .update(`${purpose}:${target}:${code}`)
      .digest("hex");
  }
}
