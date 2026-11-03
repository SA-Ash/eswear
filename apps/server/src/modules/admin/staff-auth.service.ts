import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { type Model, Types } from "mongoose";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RedisService } from "../../infra/redis/redis.module";
import { OtpService } from "../auth/otp.service";
import { verifyAgainstDummy, verifyPassword } from "../auth/password";
import { NotificationsService } from "../notifications/notifications.service";
import { Staff, type StaffRecord } from "./staff.schema";
import { ADMIN_ISSUER, type StaffUser, StaffService } from "./staff.service";

/** Password checked, waiting for the emailed code (10 minutes). */
export const ADMIN_PENDING_COOKIE = "es_adm_pending";
const PENDING_TTL_SEC = 10 * 60;
/** Wrong passwords per email before sign-in is locked for LOCK_SEC (counted for any email, so no enumeration). */
export const LOGIN_MAX_FAILURES = 5;
const LOCK_SEC = 15 * 60;
const EMAIL_CHANGE_TTL_SEC = 10 * 60;

type PendingClaims = { typ: "admin-otp"; sub: string; v: number };

/** "ow***@eswear.in": shown on the code screen without giving the address away. */
export const maskEmail = (email: string) => {
  const [user, domain] = email.split("@");
  return `${user!.slice(0, 2)}${"*".repeat(Math.max(1, user!.length - 2))}@${domain}`;
};

/**
 * Admin portal sign-in (password, then a code emailed to the account) and
 * email changes (codes to the current AND the new address). API only.
 */
@Injectable()
export class StaffAuthService {
  constructor(
    @InjectModel(Staff.name) private readonly staffModel: Model<Staff>,
    private readonly accounts: StaffService,
    private readonly otp: OtpService,
    private readonly redis: RedisService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /**
   * Sign-in step 1: email + password. Right → a 6-digit code goes to the
   * account's email and a short "pending" cookie is set; the session only
   * starts once the code is entered (verifyLogin), so a leaked password alone
   * isn't enough. Same error for unknown email, wrong password and inactive
   * accounts; LOGIN_MAX_FAILURES wrong passwords lock that email for 15 minutes.
   */
  async login(emailRaw: string, password: string, res: Response): Promise<{ email: string }> {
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
    await this.otp.send("staff_login", { kind: "email", value: s.email });
    const pending: PendingClaims = { typ: "admin-otp", sub: s._id.toString(), v: s.sessionVersion ?? 0 };
    const token = jwt.sign(pending, this.cfg.JWT_ACCESS_SECRET, {
      algorithm: "HS256",
      expiresIn: PENDING_TTL_SEC,
      issuer: ADMIN_ISSUER,
    });
    res.cookie(ADMIN_PENDING_COOKIE, token, {
      ...this.accounts.cookieBase(),
      maxAge: PENDING_TTL_SEC * 1000,
    });
    return { email: maskEmail(s.email) };
  }

  /** Sign-in step 2: the emailed code. Starts the session. */
  async verifyLogin(req: Request, res: Response, code: string): Promise<StaffRecord> {
    const s = await this.pendingStaff(req);
    await this.otp.verify("staff_login", { kind: "email", value: s.email }, code);
    const now = new Date();
    await this.staffModel.updateOne(
      { _id: s._id },
      { $set: { lastLoginAt: now, ...(s.emailVerifiedAt ? {} : { emailVerifiedAt: now }) } },
    );
    res.clearCookie(ADMIN_PENDING_COOKIE, this.accounts.cookieBase());
    this.accounts.setSession(res, s);
    return s;
  }

  /** A new sign-in code (the per-address send limit applies). */
  async resendLoginCode(req: Request): Promise<{ email: string }> {
    const s = await this.pendingStaff(req);
    await this.otp.send("staff_login", { kind: "email", value: s.email });
    return { email: maskEmail(s.email) };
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
    if (claims.typ !== "admin-otp" || !Types.ObjectId.isValid(claims.sub)) throw expired();
    const s = await this.staffModel.findById(claims.sub).lean<StaffRecord>();
    if (!s || !s.active || (s.sessionVersion ?? 0) !== claims.v) throw expired();
    return s;
  }

  // ── Email change (both addresses verified) ──

  /**
   * Step 1: password + the new address. Codes go to the CURRENT address and to
   * the NEW one; both are needed to finish, so neither a stolen session nor a
   * typo'd address can move the account.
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
        {
          newEmail: "Same as now",
        },
      );
    }
    if (await this.staffModel.exists({ email: newEmail })) {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        "Another staff account uses that email",
        {
          newEmail: "Already in use",
        },
      );
    }
    await this.otp.send("staff_email_current", { kind: "email", value: s.email });
    await this.otp.send("staff_email_new", { kind: "email", value: newEmail });
    await this.redis.client.set(this.emailChangeKey(s._id.toString()), newEmail, "EX", EMAIL_CHANGE_TTL_SEC);
    return { current: maskEmail(s.email), next: newEmail };
  }

  /** Step 2: both codes. Changes the email, ends every other session, tells the old address. */
  async confirmEmailChange(by: StaffUser, currentCode: string, newCode: string, res: Response) {
    const key = this.emailChangeKey(by.id);
    const newEmail = await this.redis.client.get(key);
    if (!newEmail) {
      throw new AppException(
        ErrorCode.OTP_EXPIRED,
        HttpStatus.BAD_REQUEST,
        "This change has expired. Start again.",
      );
    }
    const s = await this.accounts.get(by.id);
    await this.otp.verify("staff_email_current", { kind: "email", value: s.email }, currentCode);
    await this.otp.verify("staff_email_new", { kind: "email", value: newEmail }, newCode);
    await this.redis.client.del(key);
    const updated = await this.staffModel
      .findOneAndUpdate(
        { _id: s._id, email: s.email },
        { $set: { email: newEmail, emailVerifiedAt: new Date() }, $inc: { sessionVersion: 1 } },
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
    // This browser stays signed in; every other session for the account ends.
    this.accounts.setSession(res, updated);
    await this.notifications.send({
      to: { email: s.email },
      template: "staff.email_changed",
      channels: ["email"],
      data: {
        name: s.name,
        oldEmail: s.email,
        newEmail,
        at: new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date()),
      },
      critical: true,
    });
    return { oldEmail: s.email, email: newEmail };
  }

  private emailChangeKey(staffId: string) {
    return this.redis.key("admin-email-change", staffId);
  }
}
