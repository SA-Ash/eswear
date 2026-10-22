import { type CanActivate, type ExecutionContext, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { ErrorCode } from "@eswear/shared";
import { AppException, HttpStatus } from "../../common/errors/app.exception";
import type { AuthUser } from "./current-user.decorator";
import { ACCESS_COOKIE } from "./sessions.service";
import { TokensService } from "./tokens.service";

type AuthedRequest = Request & { user?: AuthUser };

const accessToken = (req: Request): string | undefined => {
  const v = (req.cookies as Record<string, unknown> | undefined)?.[ACCESS_COOKIE];
  return typeof v === "string" && v ? v : undefined;
};

/**
 * Requires a valid `es_at` cookie and puts the user on `req.user`.
 * 401 SESSION_EXPIRED → the client calls POST /v1/auth/refresh and retries.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly tokens: TokensService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = accessToken(req);
    if (!token) throw new AppException(ErrorCode.UNAUTHORIZED, HttpStatus.UNAUTHORIZED, "Please log in");
    req.user = this.tokens.verifyAccess(token);
    return true;
  }
}

/** Like SessionGuard, but anonymous requests (or stale tokens) pass with no `req.user`. */
@Injectable()
export class OptionalSessionGuard implements CanActivate {
  constructor(private readonly tokens: TokensService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = accessToken(req);
    if (token) {
      try {
        req.user = this.tokens.verifyAccess(token);
      } catch {
        // treat as anonymous
      }
    }
    return true;
  }
}
