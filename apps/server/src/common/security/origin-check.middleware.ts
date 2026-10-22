import { HttpStatus, Inject, Injectable, type NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { ErrorCode } from "@eswear/shared";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { AppException } from "../errors/app.exception";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF baseline for cookie auth: a mutating request that carries an Origin
 * header must come from one of WEB_ORIGINS. Requests without Origin
 * (server-to-server, webhooks, curl) pass; webhooks verify signatures instead.
 */
@Injectable()
export class OriginCheckMiddleware implements NestMiddleware {
  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  use(req: Request, _res: Response, next: NextFunction): void {
    const origin = req.headers.origin;
    if (SAFE_METHODS.has(req.method) || !origin || this.cfg.WEB_ORIGINS.includes(origin)) {
      return next();
    }
    next(new AppException(ErrorCode.ORIGIN_NOT_ALLOWED, HttpStatus.FORBIDDEN, "Request origin not allowed"));
  }
}
