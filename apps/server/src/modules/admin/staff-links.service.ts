import { createHash, randomBytes } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RedisService } from "../../infra/redis/redis.module";
import type { StaffLinkPurpose } from "../notifications/templates/staff";
import { NotificationsService } from "../notifications/notifications.service";

export type { StaffLinkPurpose };

/** How long each kind of link works. */
export const LINK_TTL_SEC: Record<StaffLinkPurpose, number> = {
  login: 15 * 60,
  invite: 3 * 24 * 3600,
  activate: 30 * 60,
  reset: 30 * 60,
  email_current: 30 * 60,
  email_new: 30 * 60,
  apply: 24 * 3600,
};

/** Which portal page opens each link. */
const PAGE: Record<StaffLinkPurpose, string> = {
  login: "verify",
  invite: "set-password",
  activate: "set-password",
  reset: "set-password",
  email_current: "verify",
  email_new: "verify",
  apply: "apply/continue",
};

export interface LinkPayload {
  purpose: StaffLinkPurpose;
  staffId: string;
  /** The address the link was sent to. */
  email: string;
  /** `staffId`: the account (or, for `apply`, the application). */
  /** The account's sessionVersion when issued: a password change etc. voids older links. */
  v: number;
  /** Email change: ties both links to one request. */
  changeId?: string;
}

const human = (sec: number) =>
  sec >= 86_400 ? `${sec / 86_400} days` : sec >= 3600 ? `${sec / 3600} hours` : `${sec / 60} minutes`;

/**
 * One-time links for the admin portal. The token (32 random bytes) is only
 * in the email; Redis keeps its SHA-256 → payload until it's used or expires.
 */
@Injectable()
export class StaffLinksService {
  constructor(
    private readonly redis: RedisService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Creates a link and emails it to `payload.email`. Returns the URL (scripts print it on request). */
  async send(payload: LinkPayload, name: string, extra: { newEmail?: string } = {}): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    const ttl = LINK_TTL_SEC[payload.purpose];
    await this.redis.client.set(this.key(token), JSON.stringify(payload), "EX", ttl);
    const url = `${this.cfg.WEB_URL.replace(/\/$/, "")}/admin/${PAGE[payload.purpose]}?token=${token}`;
    await this.notifications.send({
      to: { email: payload.email },
      template: "staff.link",
      channels: ["email"],
      data: { purpose: payload.purpose, name, url, expiresIn: human(ttl), ...extra },
      critical: true,
    });
    return url;
  }

  /** Uses up a link (once). Throws if it's unknown, used, expired or for another purpose. */
  async consume(token: string, purposes: StaffLinkPurpose[]): Promise<LinkPayload> {
    const invalid = () =>
      new AppException(
        ErrorCode.TOKEN_INVALID,
        HttpStatus.BAD_REQUEST,
        "This link has expired or was already used. Ask for a new one.",
      );
    if (!/^[A-Za-z0-9_-]{30,100}$/.test(token)) throw invalid();
    const key = this.key(token);
    const raw = await this.redis.client.getdel(key);
    if (!raw) throw invalid();
    const payload = JSON.parse(raw) as LinkPayload;
    if (!purposes.includes(payload.purpose)) throw invalid();
    return payload;
  }

  private key(token: string) {
    return this.redis.key("admin-link", createHash("sha256").update(token).digest("hex"));
  }
}
