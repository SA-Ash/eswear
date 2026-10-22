import { randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import jwt from "jsonwebtoken";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RedisService } from "../../infra/redis/redis.module";
import type { AuthUser } from "./current-user.decorator";

export const ACCESS_TOKEN_TTL_SEC = 15 * 60;
export const FLOW_TOKEN_TTL_SEC = 15 * 60;
const ISSUER = "eswear-api";

type AccessClaims = { typ: "access"; sub: string; email?: string; phone?: string; fn?: string };
export type SignupClaims = { typ: "signup"; kind: "email" | "phone"; target: string; jti: string };
export type ResetClaims = { typ: "reset"; sub: string; jti: string };

/** Access tokens (15 min) and single-use sign-up / password-reset tokens (15 min). HS256. */
@Injectable()
export class TokensService {
  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly redis: RedisService,
  ) {}

  signAccess(user: AuthUser): string {
    const claims: AccessClaims = {
      typ: "access",
      sub: user.id,
      email: user.email,
      phone: user.phone,
      fn: user.firstName,
    };
    return jwt.sign(claims, this.cfg.JWT_ACCESS_SECRET, {
      algorithm: "HS256",
      expiresIn: ACCESS_TOKEN_TTL_SEC,
      issuer: ISSUER,
    });
  }

  /** Throws SESSION_EXPIRED / UNAUTHORIZED; returns the user from the token. */
  verifyAccess(token: string): AuthUser {
    try {
      const c = jwt.verify(token, this.cfg.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
        issuer: ISSUER,
      }) as AccessClaims;
      if (c.typ !== "access") throw new Error("wrong token type");
      return { id: c.sub, email: c.email, phone: c.phone, firstName: c.fn };
    } catch (err) {
      const expired = err instanceof jwt.TokenExpiredError;
      throw new AppException(
        expired ? ErrorCode.SESSION_EXPIRED : ErrorCode.UNAUTHORIZED,
        HttpStatus.UNAUTHORIZED,
        expired ? "Session expired" : "Please log in",
      );
    }
  }

  signSignup(kind: "email" | "phone", target: string): string {
    return this.signFlow({ typ: "signup", kind, target, jti: randomUUID() });
  }

  signReset(userId: string): string {
    return this.signFlow({ typ: "reset", sub: userId, jti: randomUUID() });
  }

  /** Verifies a sign-up/reset token and marks it used (each works once). */
  async consumeFlow<T extends SignupClaims | ResetClaims>(token: string, typ: T["typ"]): Promise<T> {
    let claims: T;
    try {
      claims = jwt.verify(token, this.cfg.JWT_SIGNUP_SECRET, { algorithms: ["HS256"], issuer: ISSUER }) as T;
    } catch {
      throw this.invalid();
    }
    if (claims.typ !== typ || !claims.jti) throw this.invalid();
    const fresh = await this.redis.client.set(
      this.redis.key("auth", "used-token", claims.jti),
      "1",
      "EX",
      FLOW_TOKEN_TTL_SEC,
      "NX",
    );
    if (fresh !== "OK") throw this.invalid();
    return claims;
  }

  private signFlow(claims: SignupClaims | ResetClaims): string {
    return jwt.sign(claims, this.cfg.JWT_SIGNUP_SECRET, {
      algorithm: "HS256",
      expiresIn: FLOW_TOKEN_TTL_SEC,
      issuer: ISSUER,
    });
  }

  private invalid() {
    return new AppException(
      ErrorCode.TOKEN_INVALID,
      HttpStatus.UNAUTHORIZED,
      "This link or code has expired. Start again to get a new code.",
    );
  }
}
