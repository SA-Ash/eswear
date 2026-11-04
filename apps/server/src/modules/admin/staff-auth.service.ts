import { randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { type Model, Types } from "mongoose";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { RateLimiterService } from "../../common/rate-limit/rate-limiter.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RedisService } from "../../infra/redis/redis.module";
import { verifyAgainstDummy, verifyPassword } from "../auth/password";
import { NotificationsService } from "../notifications/notifications.service";
import { Staff, type StaffRecord } from "./staff.schema";
import { type LinkPayload, LINK_TTL_SEC, StaffLinksService } from "./staff-links.service";
import { ADMIN_ISSUER, type StaffUser, StaffService } from "./staff.service";

/** Password checked, sign-in link emailed: lets this browser ask for the link again. */
export const ADMIN_PENDING_COOKIE = "es_adm_pending";
const PENDING_TTL_SEC = LINK_TTL_SEC.login;
/** Wrong passwords per email before sign-in is locked for LOCK_SEC (counted for any email, so no enumeration). */
export const LOGIN_MAX_FAILURES = 5;
const LOCK_SEC = 15 * 60;
/** Links emailed per address per 10 minutes (sign-in, resend, email change). */
const LINKS_PER_ADDRESS = 5;

type PendingClaims = { typ: "admin-pending"; sub: string; v: number };

interface EmailChange {
  changeId: string;
  newEmail: string;
  current: boolean;
  next: boolean;
}

/** "ow***@eswear.in": shown on screen without giving the address away. */
export const maskEmail = (email: string) => {
  const [user, domain] = email.split("@");
  return `${user!.slice(0, 2)}${"*".repeat(Math.max(1, user!.length - 2))}@${domain}`;
};

export type LinkResult =
  | { kind: "login"; staff: StaffRecord }
  | { kind: "email_change"; done: boolean; email: string; staff: StaffRecord };

/**
 * Admin portal sign-in (password, then a one-time link emailed to the account)
 * and email changes (links to the current AND the new address). API only.
 */
@Injectable()
export class StaffAuthService {
  constructor(
    @InjectModel(Staff.name) private readonly staffModel: Model<Staff>,
    private readonly accounts: StaffService,
    private readonly links: StaffLinksService,
    private readonly limiter: RateLimiterService,
    private readonly redis: RedisService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /**
   * Sign-in: email + password. Once the account's email is verified (invite
   * accepted, a password reset, or an earlier link) that's it: the session
   * starts. Before that, the FIRST sign-in emails a one-time link and the
   * session starts only when it's opened (useLink). Same error for unknown
   * email, wrong password and inactive accounts; LOGIN_MAX_FAILURES wrong
   * passwords lock that email for 15 minutes.
   */
  async login(
    emailRaw: string,
    password: string,
    res: Response,
  ): Promise<
    { signedIn: true; staff: StaffRecord } | { signedIn: false; email: string; setPassword: boolean }
  > {
    const email = emailRaw.trim().toLowerCase();
    const failKey = this.redis.key("admin-login-fail", email);
    const failures = Number((await this.redis.client.get(failKey)) ?? 0);
    if (failures >= LOGIN_MAX_FAILURES) {
      const ttl = await this.redis.client.ttl(failKey);
      throw new AppException(
        ErrorCode.RATE_LIMITED,
        HttpStatus.TOO_MANY_REQUESTS,
        `Too many wrong passwords. Try again in ${Math.max(1, Math.ceil(ttl / 60))} minutes.`,
      );
    }
    const s = await this.staffModel.findOne({ email }).lean<StaffRecord>();
    const ok = s ? await verifyPassword(password, s.passwordHash) : await verifyAgainstDummy(password);
    if (!s || !ok || !s.active) {
      await this.redis.client.multi().incr(failKey).expire(failKey, LOCK_SEC).exec();
      throw new AppException(
        ErrorCode.INVALID_CREDENTIALS,
        HttpStatus.UNAUTHORIZED,
        "Wrong email or password",
      );
    }
    await this.redis.client.del(failKey);
    if (s.emailVerifiedAt && !s.passwordTemporary) {
      await this.staffModel.updateOne({ _id: s._id }, { $set: { lastLoginAt: new Date() } });
      res.clearCookie(ADMIN_PENDING_COOKIE, this.accounts.cookieBase());
      this.accounts.setSession(res, s);
      return { signedIn: true, staff: s };
    }
    await this.sendLoginLink(s);
    const pending: PendingClaims = { typ: "admin-pending", sub: s._id.toString(), v: s.sessionVersion ?? 0 };
    const token = jwt.sign(pending, this.cfg.JWT_ACCESS_SECRET, {
      algorithm: "HS256",
      expiresIn: PENDING_TTL_SEC,
      issuer: ADMIN_ISSUER,
    });
    res.cookie(ADMIN_PENDING_COOKIE, token, {
      ...this.accounts.cookieBase(),
      maxAge: PENDING_TTL_SEC * 1000,
    });
    return { signedIn: false, email: maskEmail(s.email), setPassword: !!s.passwordTemporary };
  }

  /** A new sign-in link for the browser that just entered the password. */
  async resendLoginLink(req: Request): Promise<{ email: string }> {
    const s = await this.pendingStaff(req);
    await this.sendLoginLink(s);
    return { email: maskEmail(s.email) };
  }

  /**
   * Opens an emailed link (the /admin/verify page posts its token).
   * Sign-in: this browser gets the session. Email change: records which side
   * confirmed, and applies the change once both have.
   */
  async useLink(token: string, res: Response): Promise<LinkResult> {
    const link = await this.links.consume(token, ["login", "email_current", "email_new"]);
    const s = await this.staffModel.findById(link.staffId).lean<StaffRecord>();
    if (!s || !s.active || (s.sessionVersion ?? 0) !== link.v) throw this.stale();
    if (link.purpose === "login") {
      if (s.email !== link.email) throw this.stale();
      const now = new Date();
      await this.staffModel.updateOne(
        { _id: s._id },
        { $set: { lastLoginAt: now, ...(s.emailVerifiedAt ? {} : { emailVerifiedAt: now }) } },
      );
      res.clearCookie(ADMIN_PENDING_COOKIE, this.accounts.cookieBase());
      this.accounts.setSession(res, s);
      return { kind: "login", staff: s };
    }
    return this.confirmEmailSide(s, link);
  }

  // ── Email change (both addresses confirmed) ──

  /**
   * Step 1: password + the new address. One link goes to the CURRENT address
   * and one to the NEW one; the email only changes once both are opened, so
   * neither a stolen session nor a mistyped address can move the account.
   */
  async startEmailChange(by: StaffUser, newEmailRaw: string, password: string) {
    const s = await this.accounts.get(by.id);
    if (!(await verifyPassword(password, s.passwordHash))) {
      throw new AppException(ErrorCode.INVALID_CREDENTIALS, HttpStatus.BAD_REQUEST, "Wrong password", {
        password: "Wrong password",
      });
    }
    const newEmail = newEmailRaw.trim().toLowerCase();
    if (newEmail === s.email) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        "That's already your email",
        { newEmail: "Same as now" },
      );
    }
    if (await this.staffModel.exists({ email: newEmail })) {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        "Another staff account uses that email",
        { newEmail: "Already in use" },
      );
    }
    await this.limit(s.email);
    await this.limit(newEmail);
    const change: EmailChange = { changeId: randomUUID(), newEmail, current: false, next: false };
    await this.redis.client.set(
      this.changeKey(s._id.toString()),
      JSON.stringify(change),
      "EX",
      LINK_TTL_SEC.email_current,
    );
    const base = { staffId: s._id.toString(), v: s.sessionVersion ?? 0, changeId: change.changeId };
    await this.links.send({ ...base, purpose: "email_current", email: s.email }, s.name, { newEmail });
    await this.links.send({ ...base, purpose: "email_new", email: newEmail }, s.name, { newEmail });
    return { current: maskEmail(s.email), next: newEmail };
  }

  private async confirmEmailSide(s: StaffRecord, link: LinkPayload): Promise<LinkResult> {
    const key = this.changeKey(s._id.toString());
    const raw = await this.redis.client.get(key);
    const change = raw ? (JSON.parse(raw) as EmailChange) : null;
    const side = link.purpose === "email_current" ? "current" : "next";
    const expected = side === "current" ? s.email : change?.newEmail;
    if (!change || change.changeId !== link.changeId || link.email !== expected) throw this.stale();
    change[side] = true;
    if (!change.current || !change.next) {
      await this.redis.client.set(key, JSON.stringify(change), "KEEPTTL");
      return { kind: "email_change", done: false, email: change.newEmail, staff: s };
    }
    await this.redis.client.del(key);
    const updated = await this.staffModel
      .findOneAndUpdate(
        { _id: s._id, email: s.email },
        { $set: { email: change.newEmail, emailVerifiedAt: new Date() }, $inc: { sessionVersion: 1 } },
        { returnDocument: "after" },
      )
      .lean<StaffRecord>()
      .catch((err: { code?: number }) => {
        if (err.code === 11000) return null;
        throw err;
      });
    if (!updated) {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        "Another staff account uses that email",
      );
    }
    // Every session for the account ends (sessionVersion); sign in again with the new email.
    await this.notifications.send({
      to: { email: s.email },
      template: "staff.email_changed",
      channels: ["email"],
      data: {
        name: s.name,
        oldEmail: s.email,
        newEmail: change.newEmail,
        at: new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date()),
      },
      critical: true,
    });
    return { kind: "email_change", done: true, email: change.newEmail, staff: updated };
  }

  // ── Helpers ──

  /**
   * Temporary password → a link to verify the email and set a new password
   * (no session until then). Otherwise (email not verified yet) → a sign-in link.
   */
  private async sendLoginLink(s: StaffRecord) {
    await this.limit(s.email);
    if (s.passwordTemporary) {
      await this.accounts.sendLink(s, "activate");
      return;
    }
    await this.links.send(
      { purpose: "login", staffId: s._id.toString(), email: s.email, v: s.sessionVersion ?? 0 },
      s.name,
    );
  }

  /** At most LINKS_PER_ADDRESS emails per address per 10 minutes (no mail-bombing). */
  private async limit(email: string) {
    const r = await this.limiter.hit(`admin-link:${email}`, LINKS_PER_ADDRESS, 600);
    if (!r.allowed) {
      throw new AppException(
        ErrorCode.RATE_LIMITED,
        HttpStatus.TOO_MANY_REQUESTS,
        `Too many emails to this address. Try again in ${Math.ceil(r.retryAfterMs / 60_000)} minutes.`,
      );
    }
  }

  private async pendingStaff(req: Request): Promise<StaffRecord> {
    const token = (req.cookies as Record<string, unknown> | undefined)?.[ADMIN_PENDING_COOKIE];
    const expired = () =>
      new AppException(
        ErrorCode.UNAUTHORIZED,
        HttpStatus.UNAUTHORIZED,
        "Your sign-in timed out. Enter your email and password again.",
      );
    if (typeof token !== "string" || !token) throw expired();
    let claims: PendingClaims;
    try {
      claims = jwt.verify(token, this.cfg.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
        issuer: ADMIN_ISSUER,
      }) as PendingClaims;
    } catch {
      throw expired();
    }
    if (claims.typ !== "admin-pending" || !Types.ObjectId.isValid(claims.sub)) throw expired();
    const s = await this.staffModel.findById(claims.sub).lean<StaffRecord>();
    if (!s || !s.active || (s.sessionVersion ?? 0) !== claims.v) throw expired();
    return s;
  }

  private stale() {
    return new AppException(
      ErrorCode.TOKEN_INVALID,
      HttpStatus.BAD_REQUEST,
      "This link is no longer valid. Ask for a new one.",
    );
  }

  private changeKey(staffId: string) {
    return this.redis.key("admin-email-change", staffId);
  }
}
