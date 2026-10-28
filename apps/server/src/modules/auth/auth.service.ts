import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { Request, Response } from "express";
import { type AuthResponse, ErrorCode, namesFromEmail, type OtpPurpose, parseTarget } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { RateLimiterService } from "../../common/rate-limit/rate-limiter.service";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { OutboxService } from "../../infra/outbox/outbox.service";
import type { User } from "../users/user.schema";
import { type UserRecord, UsersService } from "../users/users.service";
import type { AuthUser } from "./current-user.decorator";
import { GOOGLE_VERIFIER, type GoogleVerifier } from "./google.verifier";
import { MSG91_VERIFIER, type Msg91Verifier } from "./msg91.verifier";
import { OTP_TTL_SEC, OtpService, type OtpTarget } from "./otp.service";
import { hashPassword, verifyPassword } from "./password";
import { SessionsService } from "./sessions.service";
import { FLOW_TOKEN_TTL_SEC, type ResetClaims, type SignupClaims, TokensService } from "./tokens.service";

/** Per email/phone: 5 password attempts per 15 minutes (on top of the per-IP route limit). */
const LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_SEC = 15 * 60;

export interface AuthResult {
  user: UserRecord;
  isNew: boolean;
}

/** Sign-up (email/phone OTP or Google), log-in and password reset. Cookies are SessionsService's job. */
@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly otp: OtpService,
    private readonly tokens: TokensService,
    private readonly limiter: RateLimiterService,
    @Inject(GOOGLE_VERIFIER) private readonly googleVerifier: GoogleVerifier,
    @Inject(MSG91_VERIFIER) private readonly msg91: Msg91Verifier,
    private readonly sessions: SessionsService,
    private readonly tx: MongoTx,
    private readonly outbox: OutboxService,
  ) {}

  async sendOtp(purpose: OtpPurpose, input: string, via?: "sms" | "whatsapp") {
    const target = this.target(input);
    const existing = await this.findByTarget(target);
    if (purpose === "signup" && existing) {
      const message = `This ${target.kind === "email" ? "email" : "mobile number"} is already registered. Log in instead.`;
      throw new AppException(ErrorCode.ACCOUNT_EXISTS, HttpStatus.CONFLICT, message, { target: message });
    }
    if (purpose === "login" && !existing) {
      throw new AppException(
        ErrorCode.ACCOUNT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        `This ${target.kind === "email" ? "email" : "mobile number"} isn't registered. Sign up to create an account.`,
        { target: "Not registered" },
      );
    }
    let channel: "email" | "sms" | "whatsapp" = target.kind === "email" ? "email" : (via ?? "sms");
    // Reset for an unknown account: same answer, nothing sent (don't reveal who has an account).
    if (purpose === "signup" || existing) ({ channel } = await this.otp.send(purpose, target, via));
    return { sentTo: target.value, channel, expiresInSec: OTP_TTL_SEC, resendInSec: 30 };
  }

  /**
   * Signed in, at checkout: sends a code to an email / mobile number the
   * account doesn't have yet. One that belongs to another account is refused.
   */
  async sendContactOtp(userId: string, input: string, via?: "sms" | "whatsapp") {
    const target = this.target(input);
    const owner = await this.findByTarget(target);
    if (owner && owner._id.toString() !== userId) {
      const message = `This ${target.kind === "email" ? "email" : "mobile number"} is already used by another account`;
      throw new AppException(ErrorCode.ACCOUNT_EXISTS, HttpStatus.CONFLICT, message, { target: message });
    }
    const { channel } = await this.otp.send("contact", target, via);
    return { sentTo: target.value, channel, expiresInSec: OTP_TTL_SEC, resendInSec: 60 };
  }

  /** The code from `sendContactOtp` → the email / phone is saved on the account, verified. */
  async verifyContact(userId: string, input: string, code: string): Promise<UserRecord> {
    const target = this.target(input);
    await this.otp.verify("contact", target, code);
    return this.users.setVerifiedContact(userId, target.kind, target.value);
  }

  async verifyOtp(purpose: OtpPurpose, input: string, code: string) {
    const target = this.target(input);
    await this.otp.verify(purpose, target, code);
    if (purpose === "signup")
      return { token: this.tokens.signSignup(target.kind, target.value), expiresInSec: FLOW_TOKEN_TTL_SEC };
    const user = await this.findByTarget(target);
    if (!user)
      throw new AppException(
        ErrorCode.OTP_EXPIRED,
        HttpStatus.BAD_REQUEST,
        "This code has expired. Request a new one.",
      );
    return { token: this.tokens.signReset(user._id.toString()), expiresInSec: FLOW_TOKEN_TTL_SEC };
  }

  async signup(input: {
    signupToken: string;
    password?: string;
    firstName?: string;
    lastName?: string;
  }): Promise<AuthResult> {
    const claims = await this.tokens.consumeFlow<SignupClaims>(input.signupToken, "signup");
    const now = new Date();
    const data: Partial<User> =
      claims.kind === "email"
        ? { email: claims.target, emailVerifiedAt: now }
        : { phone: claims.target, phoneVerifiedAt: now };
    const suggested =
      claims.kind === "email" ? namesFromEmail(claims.target) : { firstName: "", lastName: "" };
    const user = await this.createUser({
      ...data,
      ...(input.password ? { passwordHash: await hashPassword(input.password) } : {}),
      firstName: input.firstName || suggested.firstName,
      lastName: input.lastName || suggested.lastName,
    });
    return { user, isNew: true };
  }

  /**
   * Tells "not registered" apart from "wrong password" (a product decision:
   * clearer for customers, at the cost of revealing which emails / numbers
   * have accounts; attempts stay rate-limited per account and per IP).
   */
  async login(identifier: string, password: string): Promise<AuthResult> {
    const target = parseTarget(identifier);
    if (!target) {
      throw new AppException(
        ErrorCode.INVALID_CREDENTIALS,
        HttpStatus.UNAUTHORIZED,
        "Enter a valid email or 10-digit mobile number",
      );
    }
    const what = target.kind === "email" ? "email" : "mobile number";
    const invalid = new AppException(
      ErrorCode.INVALID_CREDENTIALS,
      HttpStatus.UNAUTHORIZED,
      `Incorrect ${what} or password`,
    );
    const limit = await this.limiter.hit(`login:${target.value}`, LOGIN_ATTEMPTS, LOGIN_WINDOW_SEC);
    if (!limit.allowed) {
      const minutes = Math.ceil(limit.retryAfterMs / 60_000);
      throw new AppException(
        ErrorCode.RATE_LIMITED,
        HttpStatus.TOO_MANY_REQUESTS,
        `Too many attempts. Try again in ${minutes} min or reset your password.`,
      );
    }
    const user = await this.findByTarget(target);
    if (!user) {
      throw new AppException(
        ErrorCode.ACCOUNT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        `This ${what} isn't registered. Sign up to create an account.`,
      );
    }
    if (!user.passwordHash) {
      // Signed up with Google and never set a password.
      throw new AppException(
        ErrorCode.INVALID_CREDENTIALS,
        HttpStatus.UNAUTHORIZED,
        "This account uses Google sign-in. Continue with Google, or reset your password to set one.",
      );
    }
    if (!(await verifyPassword(password, user.passwordHash))) throw invalid;
    return { user, isNew: false };
  }

  /**
   * MSG91 OTP Widget: the number MSG91 confirms is logged in, or a new
   * (passwordless, phone-verified) account is created for it (isNew → onboarding).
   */
  async loginWithMsg91(accessToken: string): Promise<AuthResult> {
    const { phone } = await this.msg91.verify(accessToken);
    const user = await this.users.findByPhone(phone);
    if (user) return { user, isNew: false };
    return { user: await this.createUser({ phone, phoneVerifiedAt: new Date() }), isNew: true };
  }

  /** Signed in (checkout): the number MSG91 confirms is saved on the account, verified. */
  async verifyContactWithMsg91(userId: string, accessToken: string): Promise<UserRecord> {
    const { phone } = await this.msg91.verify(accessToken);
    return this.users.setVerifiedContact(userId, "phone", phone);
  }

  /** Passwordless log in with the code from sendOtp("login"). Rate limits are the OTP service's. */
  async loginWithOtp(input: string, code: string): Promise<AuthResult> {
    const target = this.target(input);
    await this.otp.verify("login", target, code);
    const user = await this.findByTarget(target);
    if (!user)
      throw new AppException(
        ErrorCode.OTP_EXPIRED,
        HttpStatus.BAD_REQUEST,
        "This code has expired. Request a new one.",
      );
    return { user, isNew: false };
  }

  /** Google: existing Google account → log in; verified email matches an account → link; else create. */
  async google(idToken: string): Promise<AuthResult> {
    const g = await this.googleVerifier.verify(idToken);
    const byGoogle = await this.users.findByGoogleId(g.sub);
    if (byGoogle) return { user: byGoogle, isNew: false };
    if (g.email && g.emailVerified) {
      const byEmail = await this.users.findByEmail(g.email);
      if (byEmail)
        return { user: await this.users.linkGoogle(byEmail._id.toString(), g.sub, g.email), isNew: false };
    }
    const fallback = g.email ? namesFromEmail(g.email) : { firstName: "", lastName: "" };
    const user = await this.createUser({
      googleId: g.sub,
      ...(g.email ? { email: g.email } : {}),
      ...(g.email && g.emailVerified ? { emailVerifiedAt: new Date() } : {}),
      firstName: g.firstName || fallback.firstName,
      lastName: g.lastName || fallback.lastName,
    });
    return { user, isNew: true };
  }

  /** Returns the user id so the caller can revoke every session. */
  async resetPassword(resetToken: string, password: string): Promise<string> {
    const claims = await this.tokens.consumeFlow<ResetClaims>(resetToken, "reset");
    await this.users.setPassword(claims.sub, await hashPassword(password));
    return claims.sub;
  }

  /**
   * POST /me/password: checks the current password (if the account has one),
   * sets the new one, logs out every other device and starts a fresh session
   * here.
   */
  async changePassword(
    authUser: AuthUser,
    currentPassword: string | undefined,
    newPassword: string,
    req: Request,
    res: Response,
  ): Promise<void> {
    const user = await this.users.getById(authUser.id);
    if (user.passwordHash) {
      const ok = currentPassword ? await verifyPassword(currentPassword, user.passwordHash) : false;
      if (!ok) {
        throw new AppException(
          ErrorCode.INVALID_CREDENTIALS,
          HttpStatus.BAD_REQUEST,
          "Your current password isn't right",
          {
            currentPassword: "Your current password isn't right",
          },
        );
      }
    }
    await this.users.setPassword(user._id.toString(), await hashPassword(newPassword));
    await this.sessions.revokeAll(user._id.toString());
    await this.sessions.start(toAuthUser(user), true, req, res);
  }

  async loadAuthUser(userId: string): Promise<AuthUser | null> {
    const u = await this.users.findById(userId);
    return u ? toAuthUser(u) : null;
  }

  async response(result: AuthResult): Promise<AuthResponse> {
    const { user } = result;
    const prefill = user.firstName || user.lastName || !user.email ? user : namesFromEmail(user.email);
    return {
      user: await this.users.toMe(user),
      isNew: result.isNew,
      namePrefill: { firstName: prefill.firstName ?? "", lastName: prefill.lastName ?? "" },
    };
  }

  /** Creates the account and its UserRegistered event together (WELCOME10 follows from the event). */
  private createUser(data: Partial<User>): Promise<UserRecord> {
    return this.tx.run(async (session) => {
      const user = await this.users.create(data, session);
      await this.outbox.add(session, { type: "UserRegistered", payload: { userId: user._id.toString() } });
      return user;
    });
  }

  private target(input: string): OtpTarget {
    const t = parseTarget(input);
    if (!t) {
      throw new AppException(
        ErrorCode.INVALID_TARGET,
        HttpStatus.BAD_REQUEST,
        "Enter a valid email or 10-digit mobile number",
        {
          target: "Enter a valid email or 10-digit mobile number",
        },
      );
    }
    return t;
  }

  private findByTarget(t: OtpTarget) {
    return t.kind === "email" ? this.users.findByEmail(t.value) : this.users.findByPhone(t.value);
  }
}

export function toAuthUser(u: UserRecord): AuthUser {
  return { id: u._id.toString(), email: u.email, phone: u.phone, firstName: u.firstName || undefined };
}
