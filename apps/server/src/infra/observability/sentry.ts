import * as Sentry from "@sentry/nestjs";

/** Headers and fields never sent to Sentry. */
const SECRET_HEADERS = [
  "authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-razorpay-signature",
  "idempotency-key",
];

let enabled = false;

/**
 * Starts Sentry when SENTRY_DSN is set (call before the Nest app is created,
 * after the env is loaded). A no-op otherwise, so dev and tests never send.
 */
export function initSentry(service: "api" | "worker"): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn || process.env.NODE_ENV === "test") return;
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "development",
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0),
    initialScope: { tags: { service } },
    beforeSend: (event) => scrub(event),
    beforeSendTransaction: (event) => scrub(event),
  });
  enabled = true;
}

export const sentryEnabled = () => enabled;

/** Reports an error with tags (queue, job, route…). No-op when Sentry is off. */
export function captureError(
  err: unknown,
  tags: Record<string, string | undefined> = {},
  extra?: Record<string, unknown>,
): void {
  if (!enabled) return;
  Sentry.withScope((scope) => {
    for (const [k, v] of Object.entries(tags)) if (v !== undefined) scope.setTag(k, v);
    if (extra) scope.setExtras(extra);
    Sentry.captureException(err);
  });
}

/** Drops request bodies, cookies, query strings and auth headers; keeps method and path. */
export function scrub<T extends Sentry.Event>(event: T): T {
  if (event.request) {
    const { method, url, headers } = event.request;
    event.request = {
      method,
      url: url?.split("?")[0],
      headers: Object.fromEntries(
        Object.entries(headers ?? {}).filter(([k]) => !SECRET_HEADERS.includes(k.toLowerCase())),
      ),
    };
  }
  delete event.user;
  return event;
}
