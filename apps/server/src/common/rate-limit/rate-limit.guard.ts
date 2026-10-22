import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from "@nestjs/common";
import { ModuleRef, Reflector } from "@nestjs/core";
import type { Request, Response } from "express";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../errors/app.exception";
import { RATE_LIMIT, type RateLimitRule } from "./rate-limit.decorator";
import { ACCESS_COOKIE } from "../../modules/auth/sessions.service";
import { TokensService } from "../../modules/auth/tokens.service";
import { RateLimiterService } from "./rate-limiter.service";

/** Resolves the value a rule counts by, e.g. the IP or the normalised `body.email`. */
export function rateLimitSubject(rule: RateLimitRule, req: Request & { user?: { id: string } }): string {
  if (rule.key === "ip") return `ip:${req.ip}`;
  if (rule.key === "user") return req.user?.id ? `user:${req.user.id}` : `ip:${req.ip}`;
  const field = rule.key.slice("body.".length);
  const value = (req.body as Record<string, unknown> | undefined)?.[field];
  // Missing field: count by IP so the limit still applies.
  return typeof value === "string" && value.trim()
    ? `${field}:${value.trim().toLowerCase()}`
    : `ip:${req.ip}`;
}

/** Global guard; only acts on routes decorated with @RateLimit. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiterService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /**
   * Global guards run before the route's SessionGuard, so `req.user` isn't set
   * yet: read the access cookie here for `key: "user"` rules. An invalid or
   * missing token counts by IP (the route's own guard still rejects it).
   */
  private resolveUser(req: Request & { user?: { id: string } }): void {
    if (req.user) return;
    const token = (req.cookies as Record<string, unknown> | undefined)?.[ACCESS_COOKIE];
    if (typeof token !== "string" || !token) return;
    try {
      req.user = this.moduleRef.get(TokensService, { strict: false }).verifyAccess(token);
    } catch {
      // anonymous / stale token
    }
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const rules = this.reflector.get<RateLimitRule[] | undefined>(RATE_LIMIT, ctx.getHandler());
    if (!rules?.length) return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: { id: string } }>();
    const res = ctx.switchToHttp().getResponse<Response>();
    const route = `${ctx.getClass().name}.${ctx.getHandler().name}`;
    if (rules.some((r) => r.key === "user")) this.resolveUser(req);

    for (const rule of rules) {
      const bucket = `${rule.name ?? route}:${rateLimitSubject(rule, req)}`;
      const result = await this.limiter.hit(bucket, rule.limit, rule.windowSec);
      if (!result.allowed) {
        const retryAfter = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
        res.setHeader("Retry-After", String(retryAfter));
        throw new AppException(
          ErrorCode.RATE_LIMITED,
          HttpStatus.TOO_MANY_REQUESTS,
          `Too many requests. Try again in ${retryAfter} s.`,
        );
      }
    }
    return true;
  }
}
