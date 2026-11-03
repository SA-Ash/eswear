import { Logger } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

/** Keys that can turn input into a MongoDB operator / path, or pollute prototypes. */
const isDangerousKey = (k: string) =>
  k.startsWith("$") || k.includes(".") || k === "__proto__" || k === "constructor" || k === "prototype";

const MAX_DEPTH = 32;

/**
 * Returns a copy of `value` without any object key that starts with `$` or
 * contains `.` (NoSQL injection like `{ "email": { "$ne": null } }`), or that
 * could pollute prototypes. Counts what was removed.
 */
export function sanitizeInput(value: unknown, depth = 0): { value: unknown; removed: number } {
  if (depth > MAX_DEPTH || value === null || typeof value !== "object") return { value, removed: 0 };
  if (Buffer.isBuffer(value) || value instanceof Date) return { value, removed: 0 };
  let removed = 0;
  if (Array.isArray(value)) {
    const out = value.map((v) => {
      const r = sanitizeInput(v, depth + 1);
      removed += r.removed;
      return r.value;
    });
    return { value: out, removed };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (isDangerousKey(k)) {
      removed++;
      continue;
    }
    const r = sanitizeInput(v, depth + 1);
    removed += r.removed;
    out[k] = r.value;
  }
  return { value: out, removed };
}

const logger = new Logger("MongoSanitize");

/**
 * Express middleware (like express-mongo-sanitize, which doesn't support
 * Express 5): strips operator keys from `req.body` and `req.query` before any
 * handler sees them. Webhooks are skipped: they're verified against the raw
 * body and parsed by their own handlers.
 */
export function mongoSanitize(opts: { skip?: (path: string) => boolean } = {}) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (opts.skip?.(req.path)) return next();
    let removed = 0;
    if (req.body && typeof req.body === "object") {
      const r = sanitizeInput(req.body);
      req.body = r.value;
      removed += r.removed;
    }
    // Express 5: req.query is a getter that re-parses the URL, so pin the clean copy.
    const q = sanitizeInput(req.query);
    if (q.removed) {
      Object.defineProperty(req, "query", {
        value: q.value,
        writable: true,
        configurable: true,
        enumerable: true,
      });
      removed += q.removed;
    }
    if (removed)
      logger.warn({ path: req.path, removed, ip: req.ip }, "Removed operator keys from request input");
    next();
  };
}
