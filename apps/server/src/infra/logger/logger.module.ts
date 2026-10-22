import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Module } from "@nestjs/common";
import { LoggerModule as PinoLoggerModule } from "nestjs-pino";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { jobContext } from "./job-context";

export const REQUEST_ID_HEADER = "x-request-id";

/** Never logged: auth material, OTPs, card fields (any of these keys, up to 2 levels deep, and in `err`). */
const SECRET_KEYS = [
  "password",
  "currentPassword",
  "newPassword",
  "otp",
  "token",
  "refreshToken",
  "accessToken",
  "secret",
  "card",
  "cvv",
  "vpa",
  "authorization",
  "cookie",
];
export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-api-key"]',
  'req.headers["x-razorpay-signature"]',
  'res.headers["set-cookie"]',
  ...SECRET_KEYS.flatMap((k) => [k, `*.${k}`, `*.*.${k}`]),
];
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * pino logging for API and worker. Every HTTP request gets an id (the
 * incoming `x-request-id` if it's sane, else a UUID), echoed back in the
 * response header and attached to every log line for that request.
 */
@Module({
  imports: [
    PinoLoggerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) => ({
        pinoHttp: {
          level: cfg.isTest ? "silent" : cfg.LOG_LEVEL,
          transport:
            cfg.isProduction || cfg.isTest
              ? undefined
              : { target: "pino-pretty", options: { singleLine: true } },
          genReqId: (req: IncomingMessage, res: ServerResponse) => {
            const incoming = req.headers[REQUEST_ID_HEADER];
            const id =
              typeof incoming === "string" && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
            res.setHeader(REQUEST_ID_HEADER, id);
            return id;
          },
          autoLogging: { ignore: (req: IncomingMessage) => req.url === "/health" || req.url === "/ready" },
          redact: { paths: REDACT_PATHS, censor: "[redacted]" },
          // Worker lines carry the job being processed (HTTP lines carry req.id).
          mixin: () => jobContext.getStore() ?? {},
          serializers: {
            req: (req: { id: string; method: string; url: string }) => ({
              id: req.id,
              method: req.method,
              url: req.url,
            }),
          },
        },
      }),
    }),
  ],
})
export class LoggerModule {}
