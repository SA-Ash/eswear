import { createHash, randomBytes, randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { CookieOptions, Request, Response } from "express";
import { type Model, Types } from "mongoose";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import type { AuthUser } from "./current-user.decorator";
import { RefreshTokenDoc } from "./refresh-token.schema";
import { ACCESS_TOKEN_TTL_SEC, TokensService } from "./tokens.service";

export const ACCESS_COOKIE = "es_at";
export const REFRESH_COOKIE = "es_rt";
const DAY_MS = 24 * 3600 * 1000;
/** "Keep me logged in". */
const PERSISTENT_TTL_MS = 30 * DAY_MS;
/** Without it the cookie dies with the browser; the server still caps the session. */
const SESSION_TTL_MS = 7 * DAY_MS;
/**
 * Two tabs refreshing at once both send the same token; the loser shouldn't
 * look like theft. Within this window a rotated token gets a plain 401
 * (the browser already holds the new cookie) instead of revoking the login.
 */
const ROTATION_GRACE_MS = 10_000;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Login sessions: access + refresh cookies, rotation, reuse detection, logout. */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    @InjectModel(RefreshTokenDoc.name) private readonly tokens: Model<RefreshTokenDoc>,
    private readonly jwt: TokensService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Starts a new login (new token family) and sets both cookies. */
  async start(user: AuthUser, persistent: boolean, req: Request, res: Response): Promise<void> {
    const refresh = await this.issue(user.id, randomUUID(), persistent, req);
    this.setCookies(res, user, refresh, persistent);
  }

  /** Rotates the refresh cookie and issues a fresh access cookie. */
  async refresh(
    req: Request,
    res: Response,
    load: (userId: string) => Promise<AuthUser | null>,
  ): Promise<AuthUser> {
    const raw = this.readRefresh(req);
    if (!raw) throw this.expired(res);
    const now = new Date();
    const current = await this.tokens
      .findOneAndUpdate(
        { tokenHash: sha256(raw), revokedAt: { $exists: false }, expiresAt: { $gt: now } },
        { $set: { revokedAt: now } },
      )
      .lean();

    if (!current) {
      const known = await this.tokens.findOne({ tokenHash: sha256(raw) }).lean();
      if (known?.revokedAt && now.getTime() - known.revokedAt.getTime() > ROTATION_GRACE_MS) {
        await this.revokeFamily(known.family);
        this.logger.warn(
          { userId: known.userId.toString(), family: known.family },
          "Refresh token reused; login revoked",
        );
        this.clearCookies(res);
        throw new AppException(ErrorCode.SESSION_REUSED, HttpStatus.UNAUTHORIZED, "Please log in again");
      }
      throw this.expired(res, !known?.revokedAt);
    }

    const user = await load(current.userId.toString());
    if (!user) {
      await this.revokeFamily(current.family);
      throw this.expired(res);
    }
    const next = await this.issue(user.id, current.family, current.persistent, req);
    this.setCookies(res, user, next, current.persistent);
    return user;
  }

  /** Ends this login (the whole token family) and clears the cookies. */
  async logout(req: Request, res: Response): Promise<void> {
    const raw = this.readRefresh(req);
    if (raw) {
      const row = await this.tokens.findOne({ tokenHash: sha256(raw) }, { family: 1 }).lean();
      if (row) await this.revokeFamily(row.family);
    }
    this.clearCookies(res);
  }

  /** Logs the user out everywhere (password reset/change). Access tokens expire within 15 min. */
  async revokeAll(userId: string): Promise<void> {
    await this.tokens.updateMany(
      { userId: new Types.ObjectId(userId), revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    );
  }

  clearCookies(res: Response): void {
    const { maxAge: _maxAge, ...base } = this.cookieBase();
    res.clearCookie(ACCESS_COOKIE, base);
    res.clearCookie(REFRESH_COOKIE, base);
  }

  private async issue(userId: string, family: string, persistent: boolean, req: Request): Promise<string> {
    const raw = randomBytes(32).toString("base64url");
    await this.tokens.create({
      userId: new Types.ObjectId(userId),
      tokenHash: sha256(raw),
      family,
      persistent,
      userAgent: req.get("user-agent")?.slice(0, 300),
      ip: req.ip,
      expiresAt: new Date(Date.now() + (persistent ? PERSISTENT_TTL_MS : SESSION_TTL_MS)),
    });
    return raw;
  }

  private revokeFamily(family: string) {
    return this.tokens.updateMany(
      { family, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    );
  }

  private setCookies(res: Response, user: AuthUser, refresh: string, persistent: boolean): void {
    const base = this.cookieBase();
    res.cookie(ACCESS_COOKIE, this.jwt.signAccess(user), { ...base, maxAge: ACCESS_TOKEN_TTL_SEC * 1000 });
    // No maxAge = session cookie, gone when the browser closes.
    res.cookie(REFRESH_COOKIE, refresh, persistent ? { ...base, maxAge: PERSISTENT_TTL_MS } : base);
  }

  private cookieBase(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: "lax",
      secure: this.cfg.isProduction,
      path: "/",
      ...(this.cfg.COOKIE_DOMAIN ? { domain: this.cfg.COOKIE_DOMAIN } : {}),
    };
  }

  private readRefresh(req: Request): string | undefined {
    const v = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
    return typeof v === "string" && v ? v : undefined;
  }

  private expired(res: Response, clear = true) {
    if (clear) this.clearCookies(res);
    return new AppException(
      ErrorCode.SESSION_EXPIRED,
      HttpStatus.UNAUTHORIZED,
      "Session expired. Please log in again.",
    );
  }
}
