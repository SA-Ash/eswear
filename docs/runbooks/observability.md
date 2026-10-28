# Observability: logs, errors, alerts

## Logs

- API and worker log **JSON lines to stdout** with pino (`infra/logger/logger.module.ts`); dev uses pino-pretty. Level: `LOG_LEVEL` (default `info`).
- **Shipping:** we don't ship logs from the app. On the EC2 server, read them with `docker compose logs -f api worker` in `/opt/eswear`; Docker keeps them per container. To keep them longer or search them, add the CloudWatch agent or a Vector / Fluent Bit container shipping to Better Stack, Grafana Loki or Datadog. Keep the JSON as-is so fields stay searchable.
- **Correlation:**
  - HTTP lines carry `req.id`, the incoming `x-request-id` or a fresh UUID. It's echoed back in the response header, so a customer report with that header leads straight to the logs.
  - Worker lines carry `queue`, `job` and `jobId` (`infra/logger/job-context.ts`), so a job's lines can be grepped together.
- **Redaction** (`REDACT_PATHS`): authorization / cookie / API-key / Razorpay-signature headers and `set-cookie`, plus any `password`, `otp`, `token`, `secret`, `card`, `cvv`, `vpa` field up to two levels deep. These are logged as `[redacted]`. Request bodies are never logged (the `req` serializer keeps only id, method and URL).
- **Searches worth saving:**
  - `msg:"ALERT*"`: every ops alert;
  - `level:50`: errors;
  - `"failed permanently"`: dead-lettered jobs;
  - `Exceptions`: unhandled 5xx.

## Errors (Sentry)

- **On** only when `SENTRY_DSN` is set. Optional: `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE` (0 = errors only). It's never on in tests.
- **Setup:** `src/instrument.api.ts` / `instrument.worker.ts` start it before anything else loads; events are tagged `service: api|worker`.
- **What's sent:**
  - API: unhandled 5xx from `AllExceptionsFilter`, tagged with route, request id and error code. Expected 4xx / `AppException`s are not sent.
  - Worker: jobs out of retries, tagged with queue, job name, job id and attempts.
- **Privacy:** `scrub()` removes request bodies, cookies, query strings, `user`, and the authorization / cookie / API-key / signature / idempotency headers.

## Alerts

`AlertsService` (`infra/observability`) sends every alert in three ways:

- always: an error log line `ALERT …`;
- `ALERT_WEBHOOK_URL`, a Slack-compatible `{ text }` POST;
- `ALERT_EMAIL`, the `ops.alert` template.

The same key alerts at most once per `ALERT_THROTTLE_SEC` (15 min). The throttle is kept in Redis, or in process memory while Redis is down.

| Alert key                                    | Raised when                                                                                            | Where                          | First look                                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `job.failed:<queue>:<job>`                   | A BullMQ job exhausted its retries (moved to the dead-letter queue). Critical for `webhooks.*` queues. | `worker-host.service.ts`       | Dead-letter queue entry (`failedReason`, `stack`); [failed payment webhook](failed-payment-webhook.md) for webhooks |
| `webhook.signature:razorpay` / `:shiprocket` | `ALERT_WEBHOOK_SIGNATURE_FAILURES` (5) bad signatures / tokens within 10 min                           | webhook controllers            | Rotated secret? Dashboard URL / token? Probing?                                                                     |
| `refill.payment_failed:<planId>`             | A plan gave up after 4 charge attempts (`RefillPaymentFailed`)                                         | `ops.jobs.ts`                  | [stuck Refill box](stuck-refill-box.md)                                                                             |
| `refill.charge_run`                          | ≥ `ALERT_REFILL_CHARGE_FAILURES` (5) failed charges in one 06:00 run                                   | `refill.engine.ts`             | Razorpay status, mandate errors in logs                                                                             |
| `reservations.expiry_spike`                  | ≥ `ALERT_RESERVATION_SPIKE` (50) unpaid checkout holds expired in one minute                           | `catalog.jobs.ts`              | Payments failing? Razorpay status, `payment.failed` webhooks                                                        |
| `ready.failing`                              | 3 consecutive failed readiness checks (Mongo / Redis from the worker, plus `READY_CHECK_URL`)          | `readiness-monitor.service.ts` | Atlas / Redis status, the API's `/ready`                                                                            |

The readiness monitor runs on a plain timer in the worker (every minute), not a BullMQ cron, so it still fires when Redis is down. Uptime checks on the API's `/ready` from outside (e.g. Better Stack) are still recommended: they catch the worker being down too.
