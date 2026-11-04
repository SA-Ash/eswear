# Handoff log

Read this, `docs/eswear-backend-architecture.md` and the task's Carry-in list before starting each task in `docs/eswear-build-plan.md`. Append a section per finished task.

---

## T00 · Decisions & external accounts — done 2026-10-22 (accounts pending)

**Built**

- `docs/decisions.md`: pricing formula with golden examples (₹4,696 → ₹2,491), coupons, returns, Refill billing, reviews, providers, account checklist.

**Decisions made**

- Pricing, coupons and delivery are taken from the built frontend; rounding to whole rupees per line is **default assumed**.
- Refill billing: Razorpay token/mandate charged by our worker (not Subscriptions): default assumed.
- Providers: MSG91 (SMS + WhatsApp), Resend, Razorpay, Shiprocket, Atlas Mumbai, S3, Upstash, Sentry: default assumed.

**Known gaps / TODO**

- **Open:** delivery fee conflict (architecture "always free" vs site "free over ₹999, else ₹79"); GST HSN + slabs (CA); silver vs stainless steel claim; real lab data.
- **Accounts not created yet** (needs company details + DNS): see the table in `docs/decisions.md` §8. Start MSG91 DLT registration first; it takes the longest.

---

## T01 · Monorepo scaffold — done 2026-10-22

**Built**

- pnpm workspaces + Turborepo at the repo root. `apps/web` (Next.js frontend, moved from `frontend/`, unchanged except package name, scripts and the `/api` rewrite), `apps/server` (NestJS: `src/main.api.ts`, `src/main.worker.ts`), `packages/shared`, `packages/api-client`, `packages/tsconfig`, `packages/eslint-config`.
- `infra/docker-compose.yml`: MongoDB 8 single-node replica set `rs0` (auto-initiated by its healthcheck), Redis 7, Mailpit.
- `.env.example` with every variable now and planned (copy to `.env`).
- Prettier (`.prettierrc.json`), ESLint (shared flat config), Husky pre-commit running lint-staged (Prettier on staged server/packages files), strict TypeScript (`noUncheckedIndexedAccess` on).

**Conventions / services introduced**

- Commands (repo root): `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`, `pnpm migrate`, `pnpm api:gen`, `pnpm format`.
- Ports: web **3000**, API **4000**, Mongo **27017** (`rs0`), Redis **6379**, Mailpit SMTP **1025** / UI **8025**.
- Import aliases: `@eswear/shared`, `@eswear/api-client` (workspace packages, built to `dist/` as CommonJS; Turborepo builds them before dependants).
- Next.js rewrites `/api/:path*` → `${API_ORIGIN}/:path*` (default `http://localhost:4000`). Next's own route handlers (e.g. `/api/places/*`) still win because plain rewrites run after the filesystem. So the browser calls `/api/v1/...`.
- Turborepo `envMode: "loose"`: env vars and `.env` reach every task (the server validates its own config).
- `apps/web` is excluded from Prettier/lint-staged so the move didn't reformat the frontend.

**Env vars added**

- `API_ORIGIN` (web): where `/api/*` is proxied.

**Decisions made during the task**

- The repo root (`iswear/`) is the monorepo root (it was already the git root). A local `frontend → apps/web` symlink is git-ignored for old habits; delete it any time.
- Versions pinned to a compatible set: TypeScript **5.9** (TS 7 is the Go compiler; ts-jest doesn't support it), NestJS **11** (nestjs-zod 5 supports ≤ 11), Mongoose 9 (driver 7), BullMQ 6 + ioredis 5, zod 4, Jest 30, pnpm 10.
- The pre-commit hook calls `./node_modules/.bin/lint-staged` so commits work without a global pnpm.

**Known gaps / TODO for later tasks**

- Docker wasn't available while building this; `infra/docker-compose.yml` follows the standard pattern but was not run here. Everything was verified against the same MongoDB 8.2 binary (replica set) and Redis.

---

## T02 · Core infrastructure — done 2026-10-22

**Built**

- Config: zod-validated env (`src/config/env.schema.ts`, `loadConfig()`); API and worker exit with a list of problems on bad config. `.env` loaded from the repo root (`loadDotenv()`).
- Logging: nestjs-pino; `x-request-id` echoed or generated, attached to every log line; pretty in dev, JSON in prod, silent in tests; auth/cookie headers redacted.
- MongoDB: `MongoModule` (autoIndex/autoCreate **off**), `MongoTx.run()`, `CountersService.next()`.
- Migrations: migrate-mongo (`apps/server/migrate-mongo-config.js`, `apps/server/migrations/`); first migration creates platform collections and indexes.
- Redis: `RedisService` (`client`, `key(...parts)`, `create()` for dedicated connections).
- Errors: `AppException(code, status, message, fields?)`, global `AllExceptionsFilter` → `{ code, message, fields? }`; `ErrorCode` in `packages/shared/src/errors.ts`; zod failures → `VALIDATION_FAILED` with per-field messages; unknown errors → `INTERNAL` without leaking details.
- Validation: nestjs-zod global `ZodValidationPipe` + `ZodSerializerInterceptor`; DTOs are `createZodDto(schema)`.
- OpenAPI: Swagger UI at `/docs` (off in production by default), JSON at `/docs/openapi.json`; `pnpm api:gen` writes `docs/api/openapi.json` (no DB needed: Nest preview mode) and regenerates `packages/api-client` (openapi-typescript + openapi-fetch, `createApiClient()`).
- Money (`packages/shared/src/money.ts`): `Paise` type, `paise()`, `rupees()`, `percentOf()`, `roundHalfAwayFromZero()`, `formatINR()` (Indian grouping, `−₹675`).
- Pagination (`packages/shared/src/pagination.ts`): `PageQuerySchema`, `Page<T>`, `pageSchema()`, `toSkipLimit()`.
- Security: helmet, cookie-parser, `trust proxy`, 100 kb body limit, `x-powered-by` off, `OriginCheckMiddleware` (mutating requests with a foreign `Origin` → 403 `ORIGIN_NOT_ALLOWED`; webhooks excluded).
- Health: `GET /health` (process up) and `GET /ready` (Mongo + Redis ping; 503 when down). Both outside `/v1`.
- Tests: Jest unit (`pnpm test`); e2e (`pnpm test:e2e`) on a real MongoDB **replica set** (mongodb-memory-server) + a throwaway `redis-server` (or `TEST_REDIS_URL`); helpers `useTestEnv()`, `createTestApp()`, `createTestWorker()`, `waitFor()`.

**Conventions / services introduced (use these, don't reinvent)**

- Any write touching more than one document: `await this.tx.run(async (session) => { ... })` and pass `session` to **every** query. The callback may be retried; no side effects inside (use the outbox).
- `CountersService.next(name, session?)`: pass the session so rolled-back transactions don't consume numbers. Order numbers `ES-#####` come from `next("order")` (T12).
- Throw `AppException(ErrorCode.X, HttpStatus.Y, message, fields?)`. New codes go in `packages/shared/src/errors.ts`.
- DTOs are zod schemas in `packages/shared/src/schemas/<module>.ts`, wrapped server-side with `createZodDto`.
- All money is `Paise` (integers); only `formatINR` makes display strings.
- **Indexes and collections only via migrations** (`pnpm --filter @eswear/server migrate:create <name>`); migrations must be safe to run twice.
- All routes are under `/v1` (`API_PREFIX`), except `/health`, `/ready`, `/docs`.
- e2e tests: call `await useTestEnv()` in `beforeAll` (fresh DB + migrations + unique Redis prefix), then `createTestApp({ controllers, providers, imports })`.

**Env vars added**

- `NODE_ENV`, `API_PORT`, `WEB_ORIGINS`, `LOG_LEVEL`, `MONGO_URL` (database name in the path, replica set), `REDIS_URL`, `REDIS_PREFIX`, `OPENAPI_UI`.

**Endpoints added (api-client regenerated: yes)**

- `GET /health`, `GET /ready`.

**Decisions made during the task**

- e2e runs Jest with `--experimental-vm-modules`: MongoDB driver 7 loads `os` via dynamic `import()`, which Jest's sandbox only allows with that flag (otherwise the handshake fails with "Missing required sub-document 'driver'"). Already in the `test:e2e` script.
- e2e applies migrations by calling each migration's `up()` on the fresh test database (migrate-mongo 14 is ESM-only and awkward inside Jest). Real environments use `pnpm migrate`.
- Money rounding is half away from zero at the paise level; the "whole rupees per line" display rule (decisions §1.1) belongs to `PricingService` in T09.

**Known gaps / TODO for later tasks**

- No auth yet: `req.user` is undefined everywhere (T06 adds `SessionGuard`).
- Sentry and log shipping are T20.

---

## T03 · Outbox, queues, worker, idempotency, rate limiting — done 2026-10-22

**Built**

- BullMQ: `QueueName` enum (`src/infra/queue/queue-names.ts`), `QueueService.add(queue, jobName, data, opts)` with defaults (5 attempts, exponential backoff from 2 s, completed jobs kept 24 h), `@QueueProcessor(queue, jobName?)`, dead-letter queue (jobs that exhaust retries are copied to `dead-letter` with reason + stack and logged at error level).
- Outbox: `outbox_events`; `OutboxService.add(session, { type, payload })` (throws outside a transaction); the worker's `OutboxRelayService` claims events with `findOneAndUpdate` (60 s lease, reclaimed if a worker dies) every `OUTBOX_RELAY_INTERVAL_MS` and enqueues them with `jobId = eventId`; `OutboxDispatcherService` runs every `@OutboxHandler(type)` for the event, retried by BullMQ.
- Event registry: `OutboxEventMap` in `packages/shared/src/events.ts` (only `System.Ping` so far, used by tests).
- Scheduler: `@Schedule(name, cron, { tz })` (default `Asia/Kolkata`) → BullMQ job schedulers on the `scheduler` queue; schedules removed from code are deleted on worker boot.
- Idempotency: `idempotency_keys` (TTL 24 h); `@Idempotent()` requires `Idempotency-Key`, replays the first successful response (`Idempotent-Replayed: true`), rejects a reused key with a different body (`422 IDEMPOTENCY_KEY_REUSED`), concurrent duplicates get `409 IDEMPOTENCY_IN_PROGRESS`, failed requests are not stored (the client can retry).
- Rate limiting: `@RateLimit({ key: 'ip' | 'user' | 'body.<field>', limit, windowSec, name? }, ...)`, Redis sliding window (atomic Lua); over the limit → `429 RATE_LIMITED` + `Retry-After`. Global guard, only acts on decorated routes.
- Webhooks: `webhook_events` (unique `{ provider, eventId }`, TTL 180 days); `WebhookIntakeService.intake(queue, { provider, eventId, type, payload })` stores, dedupes and enqueues; `markProcessed(id)`; `@RawBody()` param decorator + `verifyHmacSha256(raw, signature, secret)`.
- `WorkerModule` boots the relay, processors and schedules; `main.worker.ts` logs "Relay running" and "Worker started".

**Conventions / services introduced (use these, don't reinvent)**

- **Side effects never run inside a request** (emails, shipments, cache refresh, revalidation): write an outbox event in the same transaction and handle it in the worker with `@OutboxHandler("EventName")`.
- Add every new event type and payload to `OutboxEventMap` in `packages/shared/src/events.ts`.
- Handlers and job processors **must be idempotent** (they can run more than once).
- `@Idempotent()` on any endpoint that charges money or creates orders.
- `@RateLimit(...)` on any endpoint that sends messages or checks credentials.
- Webhooks: verify the signature (`@RawBody()` + `verifyHmacSha256`), call `WebhookIntakeService.intake`, reply 200 quickly; real work happens in the queue processor.
- **BullMQ job ids must not contain `:`**; join parts with `__` (e.g. `razorpay__evt_123`).
- New queues go in `QueueName`; modules that own processors/handlers/schedules are imported into `WorkerModule`.
- The rate-limit key for signed-in users becomes `user:<id>` automatically once T06 sets `req.user`; idempotency keys are scoped to `req.user.id` (falls back to `anon:<ip>`).

**Events added**

- `System.Ping { note }`: platform self-test.

**Env vars added**

- `OUTBOX_RELAY_INTERVAL_MS` (default 1000), `OUTBOX_BATCH_SIZE` (default 50).

**Endpoints added (api-client regenerated: yes)**

- None public (test-only controllers live in `apps/server/test/support/fixtures.ts`).

**Decisions made during the task**

- The relay hands events to BullMQ instead of calling handlers directly, so handler retries/backoff/dead-lettering reuse the queue machinery and `jobId = eventId` stops double handling when two workers race.
- If any handler for an event throws, all handlers for that event are retried, so each must be idempotent.
- Events whose dispatch fails 10 times are marked `failed` (visible in `outbox_events`).

**Known gaps / TODO for later tasks**

- No alerting on dead-letter jobs or failed outbox events yet (T20).
- No admin view of queues; inspect with Redis/BullMQ tooling or `outbox_events` for now.

**Screens the frontend can now wire**

- None yet (infrastructure only). From T06 the frontend uses `createApiClient()` from `@eswear/api-client` against `/api`.

---

## T04 · CI/CD + staging environment — done 2026-10-22 (staging accounts pending)

**Built**

- `apps/server/Dockerfile`: multi-stage (turbo prune → frozen install → build → `pnpm deploy --prod`); one image, `docker-entrypoint.sh` picks the role: `api` (default), `worker`, `migrate`. Runs as the `node` user. `.dockerignore` at the repo root.
- `.github/workflows/ci.yml`:
  - `verify` (every PR and push to `main`): install → lint → typecheck → unit → e2e (Redis service container, cached MongoDB test binary) → build.
  - `deploy-staging` (push to `main`, only when repo variable `STAGING_ENABLED=true`): build + push the image to GHCR (`:staging`, `:<sha>`) → `migrate` → Render deploy hooks for api + worker → Vercel deploy + alias → wait for `/ready`.
- `docs/deploy/staging.md`: step-by-step setup for Atlas, Upstash, Render, Vercel and the GitHub environment.

**Conventions / services introduced (use these, don't reinvent)**

- Definition of Done now includes "deployed and verified on staging" **once staging exists** (`STAGING_ENABLED=true`).
- New env vars: add to `.env.example`, `apps/server/src/config/env.schema.ts` and the Render services (and GitHub `staging` environment if CI needs them) in the same change.
- Migrations run on every deploy before the new code starts, so they must be safe to run twice and backwards-compatible with the previous release for the minutes both run.
- Runtime dependencies of the server must be in `dependencies` (the image installs `--prod`). `@eswear/shared` moved there in this task (it was wrongly a devDependency).
- The image has no HEALTHCHECK (the worker has no HTTP); set health checks per service on the platform: api → `/ready`.

**Env vars added**

- None for the app. GitHub (staging environment): secrets `STAGING_MONGO_URL`, `STAGING_API_DEPLOY_HOOK`, `STAGING_WORKER_DEPLOY_HOOK`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`; variables `STAGING_ENABLED`, `STAGING_API_URL`, `STAGING_WEB_URL`, `STAGING_WEB_DOMAIN`.

**Decisions made during the task**

- Hosting default: Render (api + worker), Vercel (web), GHCR (images). Recorded in `docs/decisions.md` §7.
- Production Node is 22 LTS (local dev runs newer Node; `engines` is `>=22`).

**Verification**

- `actionlint` passes on the workflow.
- The Dockerfile's build steps were run for real without Docker (Docker isn't usable for this user yet: socket permission denied): prune, frozen install, build and deploy succeed, giving an 85 MB production tree. From it, `migrate` applied the migration, `api` answered `/ready` (Swagger correctly off in production) and `worker` logged `Relay running`, all with `NODE_ENV=production`.

**Known gaps / TODO for later tasks**

- `docker build` itself hasn't been run (needs `sudo usermod -aG docker $USER`).
- Staging doesn't exist yet: needs the Atlas/Upstash/Render/Vercel accounts (`docs/decisions.md` §8), then `STAGING_ENABLED=true`.
- Sentry wiring is T20.

---

## T05 · Notifications foundation — done 2026-10-22 (provider accounts pending)

**Built**

- `modules/notifications`: `NotificationsService.send({ userId?, to: { email?, phone? }, template, channels, data, critical? })` → one job per channel on the `notifications` queue; `NotificationsProcessor` (worker) renders, delivers, logs every attempt and retries.
- Providers (`providers/`), chosen by config:
  - email: `smtp` (Mailpit locally / any SMTP; nodemailer), `resend` (HTTP API), `memory` (tests);
  - SMS: `msg91` (v5 Flow API, DLT template id + variables), `console` (prints to the worker log, number masked), `memory`;
  - WhatsApp: `msg91` (outbound template API), `console`, `memory`.
- Templates (`templates/`): `otp.signup`, `otp.reset`, each with email (subject, HTML, text), SMS (text, DLT template id from `MSG91_OTP_TEMPLATE_ID`, `{ otp }`) and WhatsApp (`otp_code`, one body parameter). Shared branded email layout.
- SMS → WhatsApp fallback (immediately, in the same attempt) for templates with `smsFallback: "whatsapp"` (the OTPs).
- `notification_log` (TTL 180 days, `{ userId, createdAt }` index): one entry per attempt with channel, provider, status, providerRef or error, attempt number.
- `critical: true` → 3 attempts with 1 s exponential backoff (OTPs go stale), and preferences are skipped. Marketing templates check `NOTIFICATION_PREFERENCES` (allow-all until T07).
- Provider errors carry `retryable`; permanent ones (4xx, missing DLT id) become BullMQ `UnrecoverableError` and go straight to the dead-letter queue. (Also fixed in the worker host so early-stopped jobs are dead-lettered.)
- Test command: `pnpm --filter @eswear/server notify:test -- --email you@example.com --phone +919876543210`.

**Conventions / services introduced (use these, don't reinvent)**

- **Never call a provider directly.** Always `NotificationsService.send(...)`.
- New templates: add a file in `modules/notifications/templates/`, register it in `TEMPLATES` and its data type in `TemplateData`. Define every channel it uses. SMS needs a **DLT-approved template id** first (add a config var); WhatsApp needs an approved template name.
- Template keys so far: `otp.signup`, `otp.reset`. Later: `order.confirmed`, `order.shipped`, …
- Phones are E.164 everywhere (`+919876543210`); providers convert as needed.
- Tests use `EMAIL_PROVIDER=memory` / `SMS_PROVIDER=memory` / `WHATSAPP_PROVIDER=memory` and read `MemoryInbox` (shared by API and worker in one process); `MemoryInbox.failNext.<channel>` simulates outages.

**Env vars added**

- `EMAIL_PROVIDER` (smtp | resend | memory, default smtp), `EMAIL_FROM`, `SMTP_URL`, `RESEND_API_KEY`, `SMS_PROVIDER` / `WHATSAPP_PROVIDER` (msg91 | console | memory, default console), `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`, `MSG91_WHATSAPP_NUMBER`, `NOTIFICATIONS_ALLOW_DEV_PROVIDERS`.
- Config refuses: Resend/MSG91 selected without their keys; console/memory providers in production unless `NOTIFICATIONS_ALLOW_DEV_PROVIDERS=true` (staging before MSG91 is live only).

**Decisions made during the task**

- MSG91 for both SMS and WhatsApp, Resend for email (per `docs/decisions.md` §7). Gupshup/SES env vars removed from `.env.example`.
- OTP fallback happens within one attempt (SMS fails → WhatsApp now) instead of waiting for a retry, because codes expire in 10 minutes.

**Verification**

- Unit: provider request shapes and error classification (mocked fetch), templates, config rules.
- e2e: real SMTP delivery (in-process SMTP server standing in for Mailpit), DLT variables, retry after failure with every attempt logged, SMS→WhatsApp fallback, missing-address refusal.
- `notify:test` run end to end: email received over SMTP, SMS printed by the console provider, both logged as `sent`.

**Known gaps / TODO for later tasks**

- MSG91 and Resend adapters are tested against mocked HTTP only. **Check the MSG91 payloads against the dashboard samples** once the account, DLT entity and templates exist.
- Preferences are allow-all until T07 wires `users.notificationPrefs`.

## T06 · Authentication — done 2026-10-22 (Google OAuth client pending)

**What was built**

- `modules/auth` (routes under `/v1/auth`):
  - `POST otp/send` `{ purpose: signup|reset, target, via? }`: 6-digit code by email, SMS or WhatsApp. Sign-up for an existing email/phone → 409 `ACCOUNT_EXISTS`.
  - `POST otp/verify` → a single-use, 15-minute `token` for `signup` or `password/reset`.
  - `POST signup` `{ signupToken, password, firstName?, lastName?, keepLoggedIn }` → creates the account (email/phone marked verified) and logs in.
  - `POST login` `{ identifier (email or phone, any format), password, keepLoggedIn }`.
  - `POST google` `{ idToken, keepLoggedIn }`: existing Google account → log in; verified email matching an account → link; otherwise create.
  - `POST password/forgot` (same answer whether or not the account exists; sends nothing for unknown ones), `POST password/reset` (204; logs out every device).
  - `POST refresh` (204, rotates cookies), `POST logout` (204).
- `modules/users`: `users` collection, `UsersService` (the only code touching it), `GET /v1/me`. Created here at its T07 location; T07 extends it.
- Sessions: httpOnly, `SameSite=Lax` cookies (`Secure` in production):
  - `es_at`: 15-minute HS256 JWT (`JWT_ACCESS_SECRET`), no DB lookup per request;
  - `es_rt`: opaque refresh token, SHA-256 stored in `refresh_tokens`, rotated on every refresh. 30-day cookie with "Keep me logged in", otherwise a browser-session cookie (server caps it at 7 days).
  - Reuse of a rotated refresh token (outside a 10 s two-tab grace window) revokes the whole login (token family) → 401 `SESSION_REUSED`.
- OTPs in Redis (`otp:{purpose}:{target}`): HMAC of the code only, TTL 10 min, 3 attempts (counted atomically), then the code is destroyed.
- Passwords: scrypt (N=2^15, r=8, p=1), parameters stored in the hash. Unknown accounts still run a dummy hash so timing doesn't reveal who has an account.
- Limits: OTP sends 3 per 10 min **per normalized target** (`98765 43210` and `+919876543210` share it) plus per-IP route limits; password attempts 5 per 15 min per account.
- Migration `20261022000002-users-and-refresh-tokens`: partial unique indexes on `users.email/phone/googleId`; `refresh_tokens` tokenHash unique, userId, family, TTL on expiresAt (+1 day).
- Shared (`@eswear/shared`): auth schemas (`schemas/auth.ts`), `normalizePhone` / `normalizeEmail` / `namesFromEmail` / `initialsOf`, auth error codes.

**Conventions / services introduced (use these, don't reinvent)**

- Protect a route with `@UseGuards(SessionGuard)` and read the user with `@CurrentUser() user: AuthUser` (`{ id, email?, phone?, firstName? }`). `OptionalSessionGuard` for routes that work signed-out too (cart, reviews). `AuthModule` is global.
- Client flow: on 401 `SESSION_EXPIRED` call `POST /v1/auth/refresh` once, then retry; on another 401 send the user to log in.
- Log a user out everywhere with `SessionsService.revokeAll(userId)` (T07 password change should call it).
- Phones are E.164 and emails lower-cased before any lookup; always go through `parseTarget` / `normalizePhone`.
- Optional identity fields on `users` are **omitted, never null** (the unique indexes are partial on `$type: "string"`).
- e2e: `createTestApp({ overrides: [{ provide: GOOGLE_VERIFIER, useValue: fake }] })`; OTP codes come from `MemoryInbox`. Use a distinct `X-Forwarded-For` per test so IP limits don't leak between tests.

**Env vars added**

- `JWT_ACCESS_SECRET`, `JWT_SIGNUP_SECRET` (≥ 32 chars, required and different in production; dev uses fixed dev-only secrets), `GOOGLE_OAUTH_CLIENT_ID` (Google sign-in answers 503 without it), `COOKIE_DOMAIN` (optional).

**Decisions made during the task**

- No refresh-token JWT: refresh tokens are opaque and stored hashed, so they can be revoked; access tokens are short-lived JWTs. `JWT_REFRESH_SECRET` dropped.
- Sign-up for an existing account says so (409) because the A1 screen offers "Log in instead"; password reset never reveals whether an account exists.
- An unverified Google email never links to an existing account (409 instead).
- Password reset logs out every device; access tokens already issued stay valid for up to 15 minutes.

**Verification**

- Unit: password hashing, config rules, identity helpers.
- e2e (18 tests): email and phone sign-up (phone in several formats), duplicate account, WhatsApp delivery, invalid target, 3-attempt lockout, per-target send limit across formats, single-use sign-up and reset tokens, password rules, login by email/phone with identical errors for wrong password vs unknown account, per-account login limit, session vs persistent cookie, rotation, reuse detection, two-tab grace, logout, forged token, reset logs out everywhere, forgot for unknown account sends nothing, Google create/login/link and refusal of an unverified email.
- Whole repo: typecheck, lint, 50 unit + 58 e2e tests, build, `pnpm api:gen`.

**Known gaps / TODO for later tasks**

- The frontend still uses its mock auth; wiring the A1–A8 screens to these endpoints (and the refresh-on-401 fetch wrapper) is front-end work for whichever task connects the account portal.
- Google sign-in needs the OAuth client (decisions §8); the real verifier is untested against Google until then.
- T07: profile edits, password change (call `revokeAll`), adding a second identifier (email to a phone account) with OTP verification.
- T09: `WELCOME10` at sign-up (no outbox event is emitted yet; add `User.Registered` to `OutboxEventMap` in `AuthService.signup`/`google` when needed).

## T07 · Users, addresses, uploads — done 2026-10-22 (S3 bucket pending)

**What was built**

- `modules/users` is now split in two:
  - `UsersModule` (global, imported by `CoreModule`, so the worker has it too): the `users` model, `UsersService`, `AddressesService`, and the notification-preference check.
  - `MeModule` (API only): the `/v1/me/*` routes.
- Endpoints (all need a session):
  - `GET /me`: now includes `createdAt`, `dob`, `avatarUrl`, `fit`, `notificationPrefs`, `storeCreditPaise`.
  - `PATCH /me/profile` `{ firstName?, lastName?, dob? (YYYY-MM-DD | null), email?, avatarKey? (| null) }`. `email` can be set only while the account has no verified email (phone sign-ups); it is stored unverified.
  - `PATCH /me/fit` `{ size?, inseam?, phoneCarry? }` (`null` clears), `PATCH /me/notification-prefs`.
  - `POST /me/password` `{ currentPassword?, newPassword }` (current required when the account has one): logs out every other device, keeps this one with a fresh session.
  - `GET/POST /me/addresses`, `PATCH/DELETE /me/addresses/:id`, `POST /me/addresses/:id/default`.
  - `POST /uploads/presign` `{ kind: avatar|review_photo, contentType, size }` → `{ key, uploadUrl, method: PUT, headers }`.
- Addresses are embedded in `users.addresses` (max 10), phone stored E.164, Indian state enum and PIN validation from `@eswear/shared`. The first address is the default; deleting the default promotes the oldest remaining one; editing the address text drops stale `location`/`placeId`.
- Notification preferences: templates can name a `preference` (`refillReminders | backInStock | journal`); non-critical sends of those templates are skipped when the user turned it off.
- Storage (`infra/storage`): `StorageService` with an S3 driver (private bucket, presigned PUT with signed Content-Type and Content-Length, presigned GET) and a local driver for dev/tests (files under `.data/uploads`, HMAC-signed `/v1/uploads/local/*` links that behave like presigned URLs).
- Avatar: `PATCH /me/profile { avatarKey }` checks the upload belongs to the user and exists, then queues `images.process`; the worker resizes to a 256×256 WebP (`avatars/{userId}/…`), sets it, and deletes the raw upload and the previous avatar.
- Migration `20261023000001-users-profile-defaults` backfills fit / prefs / addresses / store credit on existing users.
- Shared: `schemas/users.ts` (sizes, inseams, fit, prefs, profile), `schemas/addresses.ts` (`INDIAN_STATES`, `PinSchema`, `IndianMobileSchema`, address schemas, `MAX_ADDRESSES`), `schemas/uploads.ts` (`UPLOAD_RULES`, presign), `ChangePasswordSchema`.

**Conventions / services introduced (use these, don't reinvent)**

- Orders and Refill get a shipping address **only** via `AddressesService.getSnapshot(userId, addressId)` and store the copy. `getDefault(userId)` for prefilling checkout.
- State and PIN validation: `IndianStateSchema`, `PinSchema` (`@eswear/shared`); reuse them in checkout.
- Any upload: `POST /uploads/presign` → browser `PUT uploadUrl` with the returned headers → send `key` to the owning endpoint, which calls `UploadsService.checkUploaded(userId, kind, key)` → process in the worker (`images.process`). Reviews (T17) add a `review_photo` job to `ImagesProcessor`.
- Never build file URLs by hand: `StorageService.signedGetUrl(key)`.
- `UsersService.toMe(user)` is async now (signed avatar URL).
- Worker-only providers go in a separate module (`ImagesModule`), because API modules with guarded controllers can't be loaded in the worker.

**Env vars added**

- `STORAGE_DRIVER` (local | s3, default local; production requires s3), `STORAGE_LOCAL_DIR`, `STORAGE_LOCAL_PUBLIC_BASE` (default `/api/v1`, the browser path through the Next.js proxy), `S3_BUCKET` (required for s3), `S3_REGION`, `S3_ENDPOINT` (MinIO), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.

**Decisions made during the task**

- Staging also needs S3 (Render's disk is wiped on deploy), so `STORAGE_DRIVER=local` is refused in any production build.
- Setting an email on a phone account stores it **unverified**; verifying it (OTP) and changing a verified email are left for later.
- No MinIO in docker-compose: the local driver covers dev without another container.

**Verification**

- e2e (14): defaults, profile edits and validation, email for phone users (conflict, verified-email refusal), fit with null clearing, prefs, session required, password change (wrong current, other devices logged out, this one kept), address CRUD with default switching and promotion, validation and the 10-address cap, privacy between users, the order snapshot, the full avatar flow down to a 256×256 WebP, and upload refusals (type, size, tampered link, wrong type/size on PUT, never-uploaded and other users' keys).
- Unit: preference gating, config rules.

**Known gaps / TODO for later tasks**

- The frontend account pages (profile, addresses) still use local demo data; wiring them to these endpoints is front-end work.
- Avatar jobs that finish out of order (two uploads seconds apart) can leave the older photo.
- `savedTipIds` exists on users for T18.

## T08 · Catalog & inventory — done 2026-10-22

**What was built**

- `modules/catalog`, in three Nest modules:
  - `CatalogModule` (global, in `CoreModule`): `CatalogService`, `SaleService`, `InventoryService`, `CatalogCache`, `RevalidationService`.
  - `CatalogHttpModule` (API): `GET /v1/products`, `GET /v1/products/:slug`.
  - `CatalogWorkerModule` (worker): the `reservations.expire` and `sales.expire` crons (every minute), the `StockStateChanged` outbox handler, and the `next.revalidate` processor.
- Collections (migration `20261023000002-catalog-and-inventory`):
  - `products`: variants, colours, images, accordions, `hsn`, `popularity`, `sellsInPacks` and a `rating` summary (T17 fills it);
  - `sale_events`, `inventory`, `stock_reservations`, `stock_movements`.
- SKUs: `{STR|SBB|SLB}-{inseam}-{BLK|GRA|NVY|SND}-{S…XXL}` (e.g. `SBB-5-BLK-M`); accessories `ACC-0-{CODE}-OS` (wash bag `ACC-0-WASHBAG-OS`). Helpers `briefSku` / `accessorySku` in `@eswear/shared`.
- `GET /products?inseam&color&size&pack&kind&sort=popular|price_asc|price_desc|new`.
- `GET /products/:slug`: variants with `stock: in_stock | low (≤ threshold, default 10, with `left`) | out_of_stock`, and the active sale `{ name, percentOff, startsAt, endsAt }`. MRP only; discounted prices come from T09.
- Redis cache for list/detail (versioned keys, 5-minute TTL), dropped on stock-state changes and sale starts/ends.
- Next.js revalidation: `RevalidationService.revalidate(paths)` → queue → worker POSTs to `NEXT_REVALIDATE_URL` with `x-revalidate-secret`. The web route is `apps/web/src/app/api/revalidate/route.ts` (calls `revalidatePath`).
- Seed: `pnpm --filter @eswear/server seed` (T09 added the coupons to it).
  - Contents: 3 briefs × 4 colours × 5 sizes, plus the wash bag, the storefront photos and starting stock (100; the storefront's demo out-of-stock and low variants copied).
  - It also creates a 30-day **Launch sale, 40% off briefs only**.
  - Re-runnable; it never overwrites stock.
- Stock CLI: `pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M --add 50` / `--remove 2 --note damaged` / no flag to show the numbers.

**Conventions / services introduced (use these, don't reinvent)**

- **Never touch stock fields directly.** `InventoryService.reserve(session, orderId, lines)` / `commit` / `release` / `restock` / `adjust`, always inside the caller's `MongoTx.run`.
  - `reserve` is all-or-nothing: on failure it throws `OUT_OF_STOCK` with `fields: { [sku]: "Only N left" }`. Let it abort the transaction; don't catch it and commit.
  - Holds last 15 minutes (`RESERVATION_TTL_MIN`). After expiry the cron releases them and emits `StockReservationExpired { orderId }` (T12: mark the order expired). `commit` on a released hold throws `RESERVATION_RELEASED`.
- Variant lookups for pricing, cart and orders: `CatalogService.getVariants(skus)` → `Map<sku, { productId, slug, name, kind, hsn, mrpPaise, sellsInPacks, color, colorName, size, inseam, active }>`. Never cached.
- Sales: `SaleService.activeSaleFor(productId, at)` / `activeSalesFor(ids, at)`; window `[startsAt, endsAt)`; with overlapping sales the biggest discount wins; empty `productIds` = everything.
- Events added to `OutboxEventMap`: `VariantRestocked { sku, productId, available }` (back-in-stock, T19), `StockStateChanged`, `StockReservationExpired`, `UserRegistered` (for T09).
- Anything that changes a public page: `RevalidationService.revalidate(catalogPaths(slugs))`.

**Env vars added**

- `NEXT_REVALIDATE_URL`, `NEXT_REVALIDATE_SECRET` (≥ 16 chars) on the server; the web app reads `NEXT_REVALIDATE_SECRET` from the root `.env`. Revalidation is skipped while unset.

**Decisions made during the task**

- Colour codes: `BLK`, `GRA` (graphite), `NVY`, `SND`. The wash bag's HSN is assumed `6307` (confirm with the CA, decisions §2).
- One product per style (colours embedded), not one per colour. The shop's per-colour cards are built from `colors`/`images`.
- Bundled photos are referenced by site path (`/products/black.jpg`); uploaded images will use storage keys.

**Verification**

- e2e (12): listing order and the sale, filters/sorting/validation, variant stock states (out, low with `left`), 404, `getVariants`, 6 concurrent checkouts for the last unit (exactly one wins), all-or-nothing reservations, commit/release math with idempotency and the movement log, expiry cron and its event, restock events and safe negative adjustments, cache + page refresh after a stock-state change (the revalidation POST is checked against a fake Next.js endpoint), sale window boundaries with overlapping sales, the `sales.expire` cron.

**Known gaps / TODO for later tasks**

- The storefront still renders its static catalog (`apps/web/src/lib/catalog.ts`); switching shop/product pages to `/v1/products` is front-end work.
- `committedRefill` stays 0 until T15.

## T09 · Pricing, coupons, store credit — done 2026-10-22 (GST rates and delivery fees unconfirmed)

**What was built**

- `modules/pricing`:
  - `PricingModule` (global, in `CoreModule`): `PricingService`, `CouponsService`, `StoreCreditService`;
  - `PricingHttpModule`: `GET /v1/pricing/preview?sku`, `GET /v1/me/store-credit`;
  - `PricingWorkerModule`: WELCOME10 on sign-up.
- `PricingService.quote({ userId?, lines[], couponCode?, strictCoupon?, delivery?, paymentMethod?, useStoreCredit?, at? }) → Quote` (`QuoteSchema` in `@eswear/shared`).
  - **Line inputs:** `{ id?, purchaseType: single|pack3|refill, picks: sku[], qty }`. `single` = 1 pick, `pack3` = 3 picks of one style (colours may differ), `refill` = 1 or 3 picks. Accessories are `single` only.
  - **Per line:** MRP → sale (per pair, rounded to whole rupees half up) → plan discount (3-pack 10% / Refill 15%, not stacked, rounded per unit) → coupon share → total, plus GST (rate, taxable, tax) and the badge ("40% OFF + 15% REFILL").
  - **Totals and rows** match the cart summary: Subtotal (MRP), Sale discount, Refill Plan extra, 3-pack extra, Coupon, delivery, COD fee, Store credit, then `total`, `youSave`, `youSavePercent`, GST totals, `toFreeDelivery`, `codAllowed`.
  - Delivery: standard is free when the items total after the coupon is ≥ ₹999, otherwise ₹79; express ₹99. COD fee ₹49. COD with a Refill item → `COD_NOT_ALLOWED`. Store credit is applied last, up to the total.
  - The math is pure (`pricing.engine.ts`); golden unit tests cover every worked example in `decisions.md` §1.3 (A–G) plus invariants (coupon shares and GST always add up exactly, store credit doesn't change GST).
- Coupons (`coupons`, `coupon_redemptions`, `coupon_grants`):
  - rule types: percent or flat, min order, max discount, first order only, per-user limit, global limit, Refill exclusion, date window, and `requiresGrant` (only users granted it);
  - `validate` is read-only; `redeem(session, …)` enforces the limits atomically and is idempotent per order;
  - seeded: `SHIELD10` (10%) and `WELCOME10` (10%, first order, once, grant only).
- Sign-up now creates the user and a `UserRegistered` outbox event in one transaction; the worker grants WELCOME10.
- Store credit: `store_credit_entries` ledger plus the cached `users.storeCreditPaise`, changed together in one transaction (`credit`, `debit` idempotent per order, never below 0).
- Migration `20261023000003-pricing-coupons-store-credit`. Seed: `pnpm seed` (catalog + coupons).

**Conventions / services introduced (use these, don't reinvent)**

- **Only `PricingService.quote` computes prices.** Cart, checkout, wishlist, Refill boxes and reorder call it. Orders store `quote.lines` and `quote.totals` as their price snapshot.
- In the cart, pass the coupon without `strictCoupon` (problems come back in `couponError`); at checkout pass `strictCoupon: true`.
- Coupon redemption (`CouponsService.redeem`) and store-credit debit (`StoreCreditService.debit`) happen **inside the payment-confirmation transaction** (T12), never at cart time.
- First-order checks use the `ORDER_HISTORY` port (`placedOrderCount(userId)`); it returns 0 until **T12 provides the real implementation**.
- Delivery method and payment method are quote inputs; T11 supplies the options for a PIN.
- Pricing constants: `PRICING_RULES` in `@eswear/shared`.

**Env vars added**

- `GST_RULES_JSON` (optional JSON by HSN) overrides the GST table in `modules/pricing/gst.ts`.

**Decisions made during the task**

- **GST (unconfirmed, decisions §2):** 5% when the per-piece selling price after discounts is ≤ ₹2,500, otherwise 18%, for HSN 6107 and (assumed) 6307. Delivery/COD fees take the highest line rate.
- WELCOME10 is one shared coupon with per-user grants rather than a coupon per user, so the code stays `WELCOME10` everywhere.
- Coupon shares are split across lines in whole rupees (largest remainder), so invoices and refunds add up.

**Verification**

- Unit (16): golden examples A–G, free delivery after coupon, store credit, GST sums, Refill-excluding coupons, allocation, rounding.
- e2e (10): price box options (₹899 / ₹2,427 / ₹764 / ₹2,292), accessories, the ₹4,696 → ₹2,491 → ₹2,242 screen cart against the seeded catalog, COD + Refill and invalid line shapes rejected, lenient vs strict coupons, WELCOME10 (granted at sign-up, first order only, once, idempotent redemption), grant/login required, min/max/flat/date window/global limit/Refill exclusion, store credit credit/balance/quote/idempotent debit/insufficient.

**Known gaps / TODO for later tasks**

- The CA must confirm the HSN codes and GST slabs; the delivery fee rule (₹79 under ₹999) is "Default assumed" (decisions §1.2).
- The frontend still prices with `apps/web/src/lib/pricing.ts`; switch it to `/v1/pricing/preview` and the cart quote (T10).

## T10 · Cart & wishlist — done 2026-10-22

**What was built**

- `modules/cart`: `CartModule` (global, in `CoreModule`: `CartService`, `WishlistService`, `CartWishlistService`) and `CartHttpModule`.
- Cart (`carts`, one per user), session required:
  - `GET /cart` → `{ items, couponCode, quote, warnings, count }`. The quote's line `id` is the cart item id.
  - `GET /cart/count` (header badge, Σ qty).
  - `POST /cart/items` `{ purchaseType, picks, qty?, refillFrequencyMonths? }`; `PATCH /cart/items/:id` `{ qty?, refillFrequencyMonths?, picks? }`; `DELETE /cart/items/:id`.
  - `POST /cart/items/:id/move-to-wishlist`, `POST /cart/coupon { code }`, `DELETE /cart/coupon`.
  - Every mutation returns the whole cart.
- Items:
  - an identical item (same type, picks in any order, frequency) increases its quantity instead of adding a line;
  - Refill items default to every 4 months (2/3/4/6 allowed); one-time items can't have a frequency;
  - limits: 20 lines, quantity 10 per line;
  - shapes are validated by the pricing engine (unknown/discontinued SKUs, wrong pick counts, mixed styles).
- Soft stock check on add/update counts every pick (a 3-pack of Black M needs 3) → 409 `OUT_OF_STOCK` with `fields { sku: "Only N left" }`. If stock drops after adding, `GET /cart` shows a `low_stock` / `out_of_stock` warning instead of failing. Discontinued items stay in the cart with `available: false`, are left out of the quote, and get an `unavailable` warning.
- Coupons: `POST /cart/coupon` validates strictly against the current cart (400 with `fields.couponCode`); after that the cart's quote reports problems in `couponError` (e.g. the cart dropped under a minimum).
- Wishlist (`wishlist_items`, unique `{ userId, sku }`; `wishlist_shares`):
  - `GET/POST /me/wishlist` (POST of a saved SKU returns the existing item), `DELETE /me/wishlist/:id`;
  - `POST /me/wishlist/:id/notify { enabled }`, `POST /me/wishlist/add-all-to-cart` (one-time, qty 1; out-of-stock / discontinued / cart-full items are skipped with a reason);
  - `POST /me/wishlist/share` → one token per user, and public `GET /wishlists/shared/:token` (owner shown as "Marcus K.").
  - Items include stock state and the one-time price from `PricingService`.
- Migration `20261023000004-carts-and-wishlists`.

**Conventions / services introduced (use these, don't reinvent)**

- Checkout reads the cart **only** via `CartService.toCheckoutLines(userId)` → `{ lines (QuoteLineInput + id + refillFrequencyMonths), couponCode, unavailable[] }`. It must re-quote with `strictCoupon: true` and refuse when `unavailable` isn't empty.
- Empty the cart with `CartService.clear(session, userId)` inside the payment transaction.
- The cart never stores prices.
- Back-in-stock (T19): `WishlistService.watchers(sku)` lists users with `notifyOnRestock`; listen to `VariantRestocked`.

**Decisions made during the task**

- Guest carts are out of scope (the screens require login before add-to-cart). The frontend's local cart needs a "merge on login" step when it's wired up.
- Move to wishlist saves each distinct SKU of the item (a mixed 3-pack saves up to 3).

**Verification**

- e2e (11): auth required, the screen-04 cart (mixed Refill 3-pack box + wash bag = ₹2,491, line ids, COD off), merging, quantity/frequency/picks updates and their validation, bad shapes, coupon apply (₹2,242) / refuse / remove, soft stock (pack picks counted, out-of-stock refused, warnings after stock drops), discontinued items, checkout lines + clear in a transaction, wishlist add/idempotent/price/stock/notify/remove/privacy, move to wishlist + add-all-to-cart with an out-of-stock item, share link.

**Known gaps / TODO for later tasks**

- The frontend cart/wishlist still use localStorage (`apps/web/src/lib/store.ts`).

## T11 · Shipping & serviceability — done 2026-10-22 (Shiprocket account pending)

**What was built**

- `modules/shipping`: `ShippingModule` (global, in `CoreModule`), `ShippingHttpModule`, `ShippingWorkerModule`.
- Providers behind `SHIPPING_PROVIDER`:
  - `ShiprocketProvider` + `ShiprocketClient`: the login token is cached in Redis for 9 days and shared by every process; one re-login on 401; 2 retries with backoff on network errors / 429 / 5xx; errors carry `retryable`.
  - `MockShippingProvider` for dev/tests, with documented PIN rules in `mock.provider.ts`:
    - `79…` / `19…`: no delivery;
    - `18…`: prepaid only;
    - metros (`11`, `40`, `50`, `56`, `60`, `70`): Express too.
- `GET /v1/shipping/serviceability?pin=` (public, 60/min per IP) and `GET /v1/checkout/delivery-options?pin=` (session) → `{ pin, serviceable, codAvailable, options: [{ method, fee, freeOverPaise, etaFrom, etaTo, etaLabel, codAvailable }], message }`.
  - Standard uses the cheapest courier, shown as estimate…+2 days.
  - Express uses the fastest courier, offered only when it takes ≤ 3 days and is faster than Standard.
  - Dates are IST calendar dates from the dispatch day (14:00 IST cut-off), labelled like screen 04b ("Oct 26 – Oct 28").
  - Courier results are cached per PIN for 6 hours; dates are recomputed on every request.
  - A provider outage → 503 `SHIPPING_UNAVAILABLE`.
- Fees: the public check shows the base rule (₹79, free from ₹999; Express ₹99). Checkout options use the signed-in user's cart quote, and `codAvailable` there already applies "no COD with Refill".
- `ShippingService.createShipment(ShipmentRequest)` (adhoc order + AWB assignment on Shiprocket) and `track(awb)`, ready for T13. `packageFor(items)`: default weight and box per product kind.
- Webhook: `POST /v1/webhooks/courier-updates` (alias `/v1/webhooks/shiprocket`).
  - Checks `x-api-key` against `SHIPROCKET_WEBHOOK_TOKEN` (timing-safe) and stores the event in `webhook_events`, deduped on awb + status + timestamp.
  - Then enqueues `webhooks.shiprocket`. The worker processor only logs for now and leaves `processedAt` unset, so T13 can replay.

**Conventions / services introduced (use these, don't reinvent)**

- Checkout calls `ShippingService.deliveryOptions(userId, pin)`, then passes the chosen `method` (not a fee) into `PricingService.quote({ delivery })`; the quote is the source of the fee.
- COD is offered only if the delivery option says `codAvailable` (courier COD + no Refill item); the quote also rejects COD with Refill.
- Never call Shiprocket directly: `ShippingService` / `SHIPPING_PROVIDER`.

**Env vars added**

- `SHIPPING_PROVIDER` (mock | shiprocket, default mock; production requires shiprocket unless `SHIPPING_ALLOW_MOCK=true`), `SHIPPING_PICKUP_PIN` (default 500032; set the real office PIN).
- `SHIPROCKET_BASE_URL`, plus `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` / `SHIPROCKET_PICKUP_LOCATION` (required for shiprocket), `SHIPROCKET_WEBHOOK_TOKEN`.

**Decisions made during the task**

- Delivery fee rules stay in pricing (decisions §1.2 default assumed). Architecture §7.1's "Standard always free" is not used.
- Register `/v1/webhooks/courier-updates` in the Shiprocket dashboard: Shiprocket's docs say webhook URLs must not contain "shiprocket" (verify when setting up).
- The default pickup PIN 500032 is a placeholder for the Hyderabad office.

**Verification**

- Unit: client token caching, 401 re-login (not counted as a retry; this was a bug the test caught), 5xx retry/give-up and error classes, serviceability mapping, 404 → not serviceable, IST dates and cut-off, labels, package sizes, config rules.
- e2e (6): metro (Standard + Express with exact dates), standard-only, prepaid-only, unserviceable and invalid PINs, per-PIN cache, outage → 503, checkout fees from the cart (₹79 → free over ₹999, Express ₹99) and COD off with Refill, mock shipment + tracking, webhook token check / dedupe / queueing / unprocessed for T13.
- **Not yet checked against Shiprocket test mode** (no account): the payload field names follow the API docs.

**Known gaps / TODO for later tasks**

- T13: apply tracking updates to orders, create shipments from paid orders (`shipments.create`), pickup scheduling (`/courier/generate/pickup`).
- The frontend's checkout still uses `apps/web/src/app/(store)/checkout/delivery.ts` for dates.

## Frontend wired to T07–T11 — 2026-10-22

**What changed (apps/web)**

- `src/lib/api/shop.ts`: typed axios calls for catalog, pricing, cart, wishlist, account, addresses, uploads (`uploadFile`) and shipping.
- `src/lib/shop.ts`: cart, wishlist, coupon and address book.
  - **Signed in:** the server is the source of truth.
  - **Guests:** cart and wishlist live in localStorage and are priced by the new `POST /v1/pricing/quote`. They're merged into the account on login (the guest coupon is applied once the cart has items).
  - `lib/store.ts` re-exports the same function names, so pages kept their imports.
- `src/lib/live.ts`: live stock (`useStock`, `useStockAll`), prices (`usePrices`, `useStylePrices`, `cardPrice`) and quotes (`useQuote`, `useBoxSummary`). Pages render the static catalog first and switch to API data when it arrives.
- `src/lib/pricing.ts` no longer does price math: `quoteToSummary(quote)` reshapes the API quote for the summary panel.
- Pages now on the API:
  - shop grid, home cards, product page (stock, sale badge, prices);
  - card quick-add, cart (warnings, server coupon errors, move to wishlist);
  - checkout (`GET /cart?delivery&paymentMethod` + `GET /checkout/delivery-options?pin` for dates, fees, Express/COD availability, unserviceable PINs);
  - wishlist (notify, add all, share → `/wishlists/shared?token=…`);
  - profile (PATCH profile/fit/prefs, avatar upload, change password);
  - address book; sign-up address step (asks email sign-ups for a delivery phone); Refill box prices.
- Backend additions: `POST /v1/pricing/quote` (public, OptionalSessionGuard, 120/min per IP) and `GET /v1/cart` query options (`delivery`, `paymentMethod`, `useStoreCredit`; COD with Refill is priced as prepaid).

**Still local / demo until their tasks**

- Order placement (T12): the confirmation page saves the server-priced summary and the account cart is emptied item by item.
- Order history, Refill plan schedule (T15), saved cards, reviews, tips.
- Address labels are Home / Work / Other only (the API's enum); custom labels were removed from the form.

## T12 · Checkout & payments — done 2026-10-22 (Razorpay account pending)

**What was built**

- `modules/payments`: `PaymentsService` and a `PaymentProvider` chosen by `PAYMENTS_PROVIDER`.
  - `RazorpayProvider` (Orders, Customers, Tokens, Refunds; webhook HMAC).
  - `MockPaymentProvider` for dev/tests.
  - Collection: `payments` (one per Razorpay order, with a `refunds[]` array).
- `modules/orders`: `OrdersService` (`orders`, numbers `ES-2xxxx` from `counters`) and `CheckoutService`.
- `POST /v1/checkout` (`@Idempotent`, session):
  - Body `{ addressId | address, saveAddress?, contact, delivery, paymentMethod: upi|card|netbanking|wallet|emi|cod, useStoreCredit? }`.
  - Steps:
    1. reads the cart (`CART_EMPTY` / `CART_CHANGED`);
    2. blocks Refill (`REFILL_CHECKOUT_UNAVAILABLE` while `REFILL_CHECKOUT_ENABLED=false`);
    3. checks the PIN, the delivery option and COD availability;
    4. re-quotes strictly;
    5. in one transaction: order `pending_payment` + 15-minute stock hold + `OrderCreated`;
    6. creates the Razorpay order.
  - Response: `{ orderId, number, status, total, payment: { provider, keyId, razorpayOrderId, amount, method, customerId, prefill } }`.
  - COD and fully-store-credit orders are confirmed inside the checkout transaction (`payment: null`, status `paid`).
  - If Razorpay can't create the order: the stock is released, the order cancelled, 502 `PAYMENT_FAILED`.
- `POST /v1/webhooks/razorpay`: signature check → `webhook_events` (deduped on `X-Razorpay-Event-Id`) → worker.
  - `payment.captured` / `order.paid`, in one transaction:
    - stock committed;
    - coupon redeemed and store credit spent (both honoured even if no longer valid: the price was paid);
    - cart cleared; order → `paid`; `OrderPaid` written.
  - **Captured after the hold expired:** the stock is re-held; if it's gone, the order is cancelled and refunded in full (`OrderCancelled`).
  - `payment.failed`: the order stays payable; `GET /checkout/:id/status` returns `payment` to reopen Razorpay on the same order.
- `GET /v1/checkout/:orderId/status` for polling after Razorpay closes.
- Expired holds → order `expired` (`StockReservationExpired` handler).
- `GET/DELETE /v1/me/payment-methods`: tokens live at Razorpay (customer id on `users.razorpayCustomerId`); no card data stored.
- Dev only (`PAYMENTS_PROVIDER=mock`): `POST /v1/dev/payments/:razorpayOrderId/{capture,fail}` `{ method? }` pushes a fake Razorpay event through the real webhook pipeline.
- `ORDER_HISTORY` is now `OrdersService.placedOrderCount` (WELCOME10 really is first-order-only).
- Migration `20261024000001-orders-and-payments`.

**Conventions**

- **The webhook is the source of truth for payment**, never the browser callback.
- Order state changes only via `OrdersService.transition(session, orderId, to, note?, set?)` (allowed moves in `TRANSITIONS`; repeating the current status is a no-op).
- `createPending` / `markPaid` don't touch the cart: Refill renewals (T16) reuse them.
- Order lines are copied from the quote (`lineId` `L1…`, picks, prices, GST): never re-priced.

**Env vars:** `PAYMENTS_PROVIDER` (mock | razorpay; production requires razorpay unless `PAYMENTS_ALLOW_MOCK`), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_BASE_URL`, `REFILL_CHECKOUT_ENABLED`.

**Verification:** 14 e2e tests:

- happy path; duplicate webhook; bad signature; double-click Pay (same key → one order);
- failed then retried; expiry, then a late payment that still goes through; a late payment with stock gone → cancelled and refunded;
- last-unit race between two shoppers; COD with fee and coupon; fully store credit;
- guard rails: Refill, PIN, COD, empty cart, missing key, address; Razorpay down;
- saved address + WELCOME10 first-order rule; saved payment methods.

**Not yet:** a real test-mode UPI/card payment on staging (needs the Razorpay account).

## T13 · Fulfilment & order history — done 2026-10-22

**What was built**

- `OrderPaid` handlers (worker):
  - `order.confirmed` message (email if we have one; SMS when its DLT template id is in `MSG91_TEMPLATE_IDS`, any text with dev providers);
  - `invoices` queue → GST tax invoice PDF (`SW/26-27/00001`, per-FY series, ≤ 16 chars; CGST/SGST within Telangana, else IGST) → storage `invoices/{number}.pdf`;
  - `shipments.create` queue → `ShippingService.createShipment`, order → `processing` with `shipment { awb, courier, trackingUrl }`.
- Tracking webhook processor (replaces the T11 stub):
  - courier text → `shipped` / `out_for_delivery` / `delivered`, going through `shipped` when a step is skipped;
  - one message per step (`order.shipped`, `order.out_for_delivery`, `order.delivered`);
  - events `OrderShipped` and **`OrderDelivered { orderId, userId, productIds }`**; `deliveredAt` set;
  - AWBs that aren't orders go to returns (`RETURN_TRACKING`).
- Customer API:
  - `GET /v1/me/orders?type=all|refill|one_time|returns&page&pageSize` (placed orders only);
  - `GET /v1/me/orders/:id`: items, totals, address, payment display, shipment, invoice number, timeline, returns, `returnableUntil`, `returnable[]`;
  - `GET /v1/me/orders/:id/invoice` (10-minute signed URL);
  - `POST /v1/me/orders/:id/reorder` (adds lines back at today's prices; skips what fails).
- Dev only (`SHIPPING_PROVIDER=mock`): `POST /v1/dev/shipments/:awb/:status` (e.g. `in_transit`, `out_for_delivery`, `delivered`).
- Templates: `order.confirmed`, `order.shipped`, `order.out_for_delivery`, `order.delivered`, `return.requested`, `return.pickup_scheduled`, `return.refunded`.

**Env vars:** `WEB_URL`, `INVOICE_SELLER_NAME`, `INVOICE_SELLER_ADDRESS`, `INVOICE_SELLER_STATE`, `INVOICE_SELLER_GSTIN` (**fill in**), `MSG91_TEMPLATE_IDS` (JSON by template key).

**Verification:** 5 e2e tests (confirmation + invoice PDF + shipment; list/detail/privacy; tracking steps with messages and the 60-night window; skip-to-delivered over the real webhook; reorder) + unit (FY numbering, status mapping).

**Gaps:**

- Invoice amounts print as "Rs." (pdfkit's built-in font has no ₹).
- The delivery line's SAC 9968 and the seller details need the CA's check.
- WhatsApp order templates (`order_confirmed`, …) must be approved in MSG91 before WhatsApp is used for them.

## T14 · Returns & refunds — done 2026-10-22

**What was built**

- `modules/returns`: `returns` collection (`RT-1xxxx`), `ReturnsService`.
- Requests: `POST /v1/me/orders/:id/returns` `{ items: [{ lineId, sku, qty }], reason, comment?, refundTo: original|store_credit }`, and `GET /v1/me/returns`.
- Rules:
  - only delivered orders, within 60 nights of `deliveredAt` (`RETURN_WINDOW_CLOSED`);
  - quantities checked against what's left (pack picks count separately);
  - COD / store-credit orders refund to store credit only.
- Refund per unit = the line's paid total (coupon share included) ÷ units; delivery and COD fees aren't refunded.
- Reverse pickup (`ShippingProvider.createReturn`, Shiprocket `/orders/create/return`) on the `shipments.create` queue (job `return-pickup`) → `pickup_scheduled`.
- Receipt (pickup AWB reports `DELIVERED`, or `pnpm --filter @eswear/server return:received -- --return RT-10001 [--resellable]`):
  - restock only if resellable (webhook receipts assume worn → not resellable);
  - credit note number `CN/26-27/00001`;
  - order → `partially_returned` / `returned` and `totals.refunded` updated;
  - refund through **`PaymentsService.refund`** (any part paid with store credit goes back as store credit) or `StoreCreditService.credit`;
  - `ReturnRefunded` event; `return.*` messages.
- `refund.processed` / `refund.failed` webhooks complete refunds that Razorpay left pending.

**Verification:** 5 e2e tests:

- before delivery / after 60 nights refused;
- partial return → pickup → receipt → refund to source (₹809 per pair of a 3-pack), then the rest → `returned`;
- store-credit refunds; COD forced to store credit;
- resellable restock (idempotent);
- pending refund completed by the webhook.

**Gaps:**

- Credit notes have a number but no PDF yet.
- Exchanges aren't in v1 (decisions §3).
- A failed Razorpay refund is logged for a manual refund (no retry UI).

## Frontend wired to T12–T14 — 2026-10-22

- Checkout (`apps/web/src/app/(store)/checkout/CheckoutForm.tsx`):
  - places the order with `POST /v1/checkout` (fresh `Idempotency-Key` per attempt; a saved address picked as-is is sent by id);
  - prepaid → Razorpay Checkout (`src/lib/razorpay.ts`) or, with mock payments, a "Test payment" dialog that calls the dev simulator;
  - then polls `/checkout/:id/status`. A failed or closed payment keeps the order: Pay reopens it.
  - Card / UPI / bank details are no longer typed into our page (Razorpay's window collects them).
- Confirmation (`/checkout/confirmation?order=…`): loads the order from the API (waits while the webhook lands), shows items/totals/address/payment, downloads the invoice.
- Order history (`/account/orders`, deep link `?order=…`):
  - lists orders by type; live orders get a tracking strip;
  - details show items, payment, courier/AWB, timeline and returns;
  - invoice, reorder (`ReorderButton`), and a return form (per-unit quantities, reason, refund to source or store credit; COD → store credit only).
- Account overview: recent orders from the API.
- Payment page: saved methods from Razorpay (remove only; cards are saved in Razorpay's window), store-credit balance.
- Still local until their tasks: the Refill plan pages (T15), saved tips, reviews.

## T15 · Refill plan management — done 2026-10-22

**What was built**

- `modules/refill`: `refill_plans`, `refill_boxes`, `mandates`; `RefillService`, `/v1/me/refill` routes.
- Checkout with Refill lines:
  - card or UPI only (`REFILL_PAYMENT_METHOD`); a ₹0 total is refused;
  - order `type: "refill"`;
  - the first payment registers a recurring token (`PaymentSession.recurring: true`; pass `recurring: "1"` to Razorpay Checkout).
  - `OrderPaid` → plan `active` + the next 3 boxes (`REFILL_UPCOMING_BOXES`).
- Plan actions:
  - edit the next box (≤ 6 pairs);
  - frequency; skip / undo; delay up to 8 weeks;
  - pause / resume / cancel; delivery address;
  - update the payment method (₹1 mandate registration, `purpose: "mandate"`).
- Box lock: 00:00 IST, three days before the 06:00 IST ship date (`REFILL_BOX_LOCKED`). Dates are in `refill-dates.ts`.
- Config: `REFILL_CHECKOUT_ENABLED` (now on), `REFILL_MANDATE_MAX_PAISE` (₹6,000).

**Verification:** 8 e2e tests (`test/refill.e2e-spec.ts`).

## T16 · Refill engine — done 2026-10-22

- Crons (IST):
  - `refill.generate` 01:00 tops up upcoming boxes;
  - `refill.lock` 02:00 locks boxes and commits their stock (`InventoryService.commitRefill`);
  - `refill.charge` 06:00 creates a `refill` order and charges the mandate (`chargeRecurring`);
  - `refill.reminder` 09:00 sends the reminder (preference `refillReminders`).
- Failed charge: retried every 24 h, 4 attempts (`MAX_CHARGE_ATTEMPTS`), then the plan → `payment_failed` + email.
- A pending charge completes via the `payment.captured` webhook.
- Paid / shipped / delivered renewals update the box and the plan stats.
- `POST /v1/me/refill/ship-now` (`Idempotency-Key`) charges and ships the next box today.

**Verification:** 5 e2e tests with a fake clock (`test/refill-engine.e2e-spec.ts`):

- full cycle;
- retries → `payment_failed`;
- ship-now;
- reminders;
- webhook-completed charge.

**Gaps:** real Razorpay recurring needs the account's subscriptions/mandates feature enabled; the mock covers it locally.

## T17 · Reviews — done 2026-10-22

- `modules/reviews`: `reviews`, `review_votes`, `review_reports`.
- `POST /v1/reviews`: one review per user per product; edits upsert and go back to pending.
- `GET /v1/reviews?product&sort&rating&page`, `/reviews/summary`, `/reviews/top`, `GET/DELETE /v1/me/reviews`.
- Helpful and report votes count once per user.
- Reviews are "verified" when the user has a delivered order of the product.
- Photos (≤ 3) go up through `/uploads`; the `review_photo` job resizes them to 1600 px WebP.
- Moderation: `pnpm --filter @eswear/server reviews:moderate -- --list | --approve <id> | --reject <id>`.
- `ReviewChanged` → `ratings.recompute` sets `products.rating`, clears the catalog cache and revalidates the pages.

**Verification:** 6 e2e tests (`test/reviews.e2e-spec.ts`).

## T18 · Content, support & search — done 2026-10-22

- `modules/content`: `tips`, `faqs`, `lab_results`, `lab_reports`, `contact_messages`, `newsletter_subscribers`. Migration `20261025000003-content` also adds the text indexes:
  - products: name, keywords, description;
  - tips: title, summary;
  - faqs: question, answer.
- Content is seeded by `pnpm seed` (`content.seed.ts`; idempotent) until there's a CMS:
  - 7 tips, 7 FAQs;
  - **placeholder** lab rows and a placeholder ASTM D4935 PDF (decisions §6).
- Routes:
  - `GET /v1/tips?category&saved`, `/tips/:slug`, `POST|DELETE /v1/me/tips/:id/save`;
  - `GET /v1/faqs?page=science|general`, `/lab-results`, `/lab-reports`, `/lab-reports/:id` (signed URL, 10 min);
  - `POST /v1/contact`: 5 per IP per hour; a filled `website` honeypot is dropped silently. It emails the sender `contact.received` and `CONTACT_INBOX` `contact.internal`.
  - `POST /v1/newsletter` (double opt-in, same answer whether or not the address is subscribed), `/newsletter/confirm`, `/newsletter/unsubscribe` (token from the email link `WEB_URL/newsletter?confirm=…`).
  - `GET /v1/search?q`: products, tips and FAQs. Matching uses `$text` with a word-prefix fallback ("box", "nav"); a colour word deep-links `?color=`.

**Verification:** 5 e2e tests (`test/content.e2e-spec.ts`). Full suite: 18 suites, 162 tests passing.

**Gaps:**

- No admin UI for contact messages or content (edit the seed or the DB).
- Lab figures and the report are placeholders until the lab report arrives.

## Frontend wired to T15–T18 — 2026-10-22

- **Refill** (`src/lib/refill.ts`): the account card, `/account/refill`, `/account/refill/edit` and the Addresses "Refill box" badge all use `/me/refill`.
  - Supported actions: skip / undo, delay (1–8 weeks), pause / resume / cancel, frequency, next-box pairs (blocked once the box is locked), address, ship-now.
  - Payment-failed → "Update payment method" (₹1 AutoPay registration; mock dialog in dev).
  - Checkout with Refill lines offers UPI / card only and passes `recurring: "1"` to Razorpay.
- **Reviews** (`src/lib/reviews.ts`): the home carousel (`/reviews/top`), `/reviews` (server-side filter, sort and pages), the product rating line, and the write / delete flows (sign-in, photo upload) are on the API.
  - "Your reviews awaiting check" lists pending reviews.
  - The "3 ★ & below" chip became separate 3 / 2 / 1 ★ chips, because the API filters by exact rating.
- **Content** (`src/lib/content.ts`): `/account/tips` (save / unsave), the Overview tips, the Science page's live lab table, FAQs and report download (static figures remain as a fallback), the contact form (with honeypot), the footer newsletter plus the `/newsletter?confirm|unsubscribe` page, and header search.
- Old localStorage keys (`eswear.refill.v2`, `eswear.reviews*`, `eswear.savedTips`, `eswear.refillAddressId`) are no longer read.

## T19 · Overview & back-in-stock — done 2026-10-22

- `GET /v1/me/overview` (`modules/overview`) returns `OverviewSchema` in `packages/shared/src/schemas/overview.ts`:
  - **Refill card:** status, next ship date, lock time, days to go, next box pairs and total, payment, and the allowed actions (`editBox`, `skip`, `delay`, `shipNow`, `pause`, `resume`, `updatePayment`).
  - **Your drawer:** pairs owned (delivered pairs, less received or refunded returns; accessories don't count), money saved on the plan, pairs delivered more than 12 months ago, and the last delivery date.
  - **Also:** the 3 most recent orders and 3 tips (featured first).
- Back-in-stock (`cart/stock-alerts.jobs.ts`, worker):
  - Trigger: `VariantRestocked` → `stock.back_in_stock` email to wishlist watchers with "Notify me" on.
  - Once sent, "Notify me" is cleared (one-shot).
  - Users who turned off `backInStock` get no email and keep the flag.
  - Redis dedupes per user and SKU for 24 h, so stock that sells out and comes back the same day doesn't email twice.
- Restock date: `inventory.restockEta`, set with `pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-SND-L --eta 2026-11-06` (clear it with `--eta none`). It's cleared automatically on restock.
  - It's exposed as `restockEta` on product variants and wishlist items. Wishlist items also have `left`.
  - Web: "Out of stock · back Nov 6" on the wishlist and "Sold out · back Nov 6" on the product page.
- Web: the account overview drawer, recent orders and tips come from `/me/overview`. The demo `DRAWER` constant is gone.
- `istDate` moved to `infra/clock/ist.ts` (re-exported from `refill-dates.ts`).

**Verification:** 4 e2e tests (`test/overview.e2e-spec.ts`):

- overview shape for a new and an active customer;
- drawer math with a 13-month-old pack;
- the paused plan's allowed actions;
- restock emails each watcher exactly once (a second restock within 24 h sends nothing) and respects the preference;
- ETA on wishlist items and variants.

## T20 · Hardening & observability — done 2026-10-22 (production items pending)

**Security** (`docs/security-review.md` has the full checklist)

- Fixed a rate-limit bug: per-user limits were counting by IP, because the guard ran before `SessionGuard`. They're now keyed on the session cookie; `test/rate-limit-user.e2e-spec.ts` covers it.
- Added the missing limits, including all of `/me`.
- Capped input sizes and pagination in the shared schemas.
- Dev simulators are refused in production.
- Production now refuses to start with the mock payments provider (`PAYMENTS_ALLOW_MOCK` lets staging use it).
- Web security headers (frame-ancestors CSP, XFO, nosniff, Referrer/Permissions-Policy, HSTS in production).
- Dependency audit: 59 advisories (1 critical, 23 high) → 1 moderate. Secrets audit is clean.
- **Open:** a `script-src` CSP (needs nonces) and the `trust proxy` hop count at deploy.

**DPDP**

- `GET /v1/me/export`: a JSON download of everything we hold.
- `DELETE /v1/me` with `{ confirm: "DELETE", password? }`.
  - It's refused while an order is on its way or a return is open.
  - It cancels the Refill plan and its token and sends an `account.deleted` email.
  - It anonymises the user, masks order contact details but keeps invoice data, and deletes the wishlist, cart and pending reviews.
  - Approved reviews show "Former customer". Deleted users get 401 everywhere.
- Web: "Download my data" and "Delete account" on `/account/profile`.

**Observability** (`docs/runbooks/observability.md`)

- Sentry (`@sentry/nestjs`) on the API (5xx only) and the worker (jobs out of retries), when `SENTRY_DSN` is set. Bodies, cookies and auth headers are scrubbed.
- `AlertsService` logs every alert, and also posts to `ALERT_WEBHOOK_URL` (Slack-style) and emails `ALERT_EMAIL` when set. Each alert key is sent at most once per 15 minutes. It alerts on:
  - jobs out of retries;
  - webhook signature failure bursts;
  - a Refill plan going `payment_failed`, and daily charge runs with many failures;
  - reservation-expiry spikes;
  - `/ready` failing 3 times in a row (checked from the worker).
- Log redaction list; worker log lines carry the queue and job id.

**Performance** (`docs/performance.md`, `load/`)

- `pnpm --filter @eswear/server db:explain` checks the hot queries for index use.
- Migration `20261026000002-perf-indexes` added 4 missing indexes, so every hot query now uses one.
- `cache:stats` reports the catalog cache hit rate: 99.998% under load.
- k6 scripts plus Node runners. Results on a dev laptop: product p95 5 ms (target 200), checkout p95 146 ms (target 800).

**Backups & ops**

- `pnpm db:backup` and `pnpm db:restore-test` (`ops/backup/`). The restore drill on 2026-10-22 passed: all 36 collections matched on documents and indexes.
- Production uses Atlas continuous backup; the settings are in the runbook.
- New ops scripts: `webhooks:replay`, `refill:run -- <step>`, `refund:manual`.
- Runbooks in `docs/runbooks/`: failed payment webhook, stuck Refill box, manual refund, stock correction, review moderation, backup/restore, observability.

**Verification:** server unit tests 64 passed; e2e 22 suites, 174 tests passed; lint and typecheck clean; `next build` passes.

**Not done here** (they need the real production accounts):

- an Atlas point-in-time restore test;
- Sentry and alert destinations;
- shipping logs to a log store;
- load tests on production-like infrastructure.

## Launch changes and AWS hosting (2026-10-28)

- **Catalog:**
  - one product, Shield Boxer Brief, in Black / Graphite / Navy, sizes **XS–XL** (`LAUNCH_RANGE`, packages/shared);
  - MRP **₹1,299**, launch sale **₹400 off → ₹899** (`LAUNCH_SALE`; the sale supports a fixed `amountOffPaise`);
  - fabric copy: knitted stainless steel panel, 90% modal / 10% elastane.
- **Launch rules** (env, the same for API and website): `FREE_DELIVERY=true`, `COD_ENABLED=false`, `EXPRESS_DELIVERY_ENABLED=false`, `REFILL_CHECKOUT_ENABLED=false`.
- **Sign-in:** phone only (`EMAIL_AUTH_ENABLED` / `GOOGLE_AUTH_ENABLED` are off in `apps/web/src/lib/features.ts`; the API still supports both).
- **Hosting moved to AWS:** Render and Vercel removed (`render.yaml`, the old deploy guides and CI jobs).
  - **Server:** one EC2 instance running Caddy + web + API + worker + Redis (`infra/aws/`).
  - **Images:** in ECR. **Deploys:** `deploy-aws` CI job (manual, approved) through SSM.
  - **Website image:** `apps/web/Dockerfile` (Next.js standalone, `NEXT_STANDALONE=1`).
  - **Server image:** now includes `dist/scripts` (seed and the ops scripts).
  - **Proxy setting:** `TRUST_PROXY` env (AWS: `loopback, linklocal, uniquelocal`).
  - **Guide:** `docs/deploy/aws.md`.
- **Verified locally:** both images build. The website image serves the pages and proxies `/api/*` (~59 MB RAM). The server image runs the scripts in production mode. Full e2e suite: 24 suites, 179 tests. Lint and typecheck clean.

## Own delivery, Shiprocket removed, order cancellation (2026-11-03)

- **Shiprocket removed.** We deliver ourselves, all over India.
  - `SHIPPING_PROVIDER` is now `own | mock` (production requires `own`). `OwnDeliveryProvider`: every PIN is deliverable, one standard estimate of `DELIVERY_DAYS` (default 5) … +2 days, nothing booked outside.
  - Deleted: `ShiprocketClient` / `ShiprocketProvider`, the `/v1/webhooks/shiprocket` + `/courier-updates` endpoint, and every `SHIPROCKET_*` / `SHIPPING_PICKUP_PIN` variable. An env still saying `SHIPPING_PROVIDER=shiprocket` fails at startup.
  - Queue `webhooks.shiprocket` is now `courier.updates` (webhook provider `courier`); only the dev simulator (`/v1/dev/shipments/:awb/:status`, mock) feeds it. Old `shiprocket` rows in `webhook_events` still replay there.
  - Unknown PINs or a provider failure no longer block checkout: `ShippingService` falls back to a standard, prepaid-only estimate.
  - **Backup** of everything that was in Shiprocket (15 orders, ES-20002 … ES-20020): `backups/shiprocket/2026-11-03/` (git-ignored, customer data).
- **Admin delivery actions** (`/admin/orders/:id`): `POST /v1/admin/orders/:id/status` `{ status: shipped | out_for_delivery | delivered }` (any staff; via `shipped` when skipped; same customer messages as courier updates); audited.
- **Cancel** (`POST /v1/admin/orders/:id/cancel` `{ reason }`, super admin): paid / packing orders only; restocks, refunds what's left on the payment through Razorpay, emits `OrderCancelled`.
- **`order.cancelled` message** (email + WhatsApp `order_cancelled` {{1}} order, {{2}} refund amount): sent on every `OrderCancelled`, i.e. staff cancellations and late payments for sold-out stock.

## Admin portal hardening (2026-11-03, links since 2026-11-04)

- **Everything is one-time emailed links** (`StaffLinksService`: 32-byte token in the email only, SHA-256 → payload in Redis, used once with GETDEL; a password change / reset / deactivation voids older links via `sessionVersion`). Template `staff.link`.
- **Sign-in:** `POST /v1/admin/auth/login` (email + password). Email already verified (`staff.emailVerifiedAt`, set by accepting the invite, a reset link or a sign-in link) → signed in at once (`{ signedIn: true, … }`). Not yet → **first sign-in only**: a sign-in link is emailed (15 min) and `es_adm_pending` is set (that browser can `login/resend`); the link opens `/admin/verify`, which posts the token to `POST /v1/admin/auth/link`, and the browser that opens it gets the 8 h session.
- **New accounts get a temporary password** (`staff.passwordTemporary`), shown once: `create-staff.js` prints it (`--reset --email …` for a new one), Staff → Add someone / approving a request / Reset password show it to the super admin. Signing in with it returns `{ linkSent: true, setPassword: true }` and emails an **activate** link (30 min) to `/admin/set-password`: new password + confirm (`POST /v1/admin/auth/password/set { token, password, confirmPassword }`, ≥ 10 chars, must match, must differ from the old one) → the temporary password is replaced, the email is verified, and that browser is signed in.
- **Forgot password:** `/admin/forgot-password` → `POST /v1/admin/auth/password/forgot` (same reply for any email) → reset link (30 min) → set-password page. A super admin's "Reset password" kills the old password and sessions and gives a new temporary one (same flow as a new account).
- **Email change:** `POST /v1/admin/auth/email { newEmail, password }` emails a link to the current address and one to the new one (30 min); the email changes once both are opened, every session ends, and the old address gets `staff.email_changed`.
- **Lockout / limits:** 5 wrong passwords lock an email (known or not) for 15 minutes; at most 5 portal emails per address per 10 minutes; route limits on login (8 / email, 20 / IP per 15 min, 60 / IP per day), link (30 / IP per 15 min), forgot (3 / email per hour), set-password.
- `StaffAuthService` (API only) holds sign-in, links and email change; `StaffService` + `StaffLinksService` (also in the worker / scripts) keep accounts, invites and resets.
- **NoSQL injection:** `mongoSanitize()` (bootstrap) strips keys starting with `$` or containing `.` (and `__proto__` / `constructor` / `prototype`) from every request body and query before handlers run; webhooks are skipped (verified against the raw body). Zod DTOs then reject the emptied fields.

## Sales role, customer queries, products manager, live storefront catalog (2026-11-04)

- **Roles:** `sales < admin < super_admin` (`STAFF_ROLES`). `StaffGuard` + `@MinRole(role)`: a higher role can do everything a lower one can. Admin routes default to **admin** unless opened with `@MinRole("sales")` (dashboard, orders list / detail / export / status, customers, queries; `admin/auth/*` is open to every account). `@SuperAdminOnly()` = `@MinRole("super_admin")`.
- **Customer queries** (`/admin/queries`, sales+): the contact form inbox (`contact_messages`, now with `replies[]` and status new / replied / closed / spam). `POST /v1/admin/queries/:id/reply` emails the answer (`contact.reply`, `replyTo` = CONTACT_INBOX so the customer's answer reaches the team); `PATCH …/:id { status }`. `/auth/me` returns `newQueries` for the sidebar badge. Emails can now carry `replyTo` (Resend `reply_to`, SMTP `replyTo`).
- **Products** (`/admin/products`, admin+): name, description, info sections, MRP, HSN, sort order, search words, packs on/off, show / hide; colours × sizes on / off sale and new combinations (stock rows at 0, existing rows kept); photos (presign → PUT → `POST …/images`, resized to a 2000 px WebP under `catalog/<productId>/`, reorder / alt / colour / remove with `PUT …/images`); new products (`POST /v1/admin/products`: name, 2–5 letter style code, inseam, MRP, colours, sizes; starts hidden with 0 stock). Super admins only: `PUT …/:id/sale { inSale }` (launch sale membership). Every change drops the catalog cache and revalidates `/`, `/shop`, `/shop/<slug>`.
- **Product photos** are public at `GET /v1/media/catalog/<productId>/<uuid>.webp` (year-long immutable cache; nothing outside `catalog/` is reachable). The catalog API returns them as `/api/v1/media/…` (through the website's proxy).
- **SKUs:** `SKU_PATTERN` now accepts any 2–5 letter style code (`SSP-5-BLK-M`).
- **`pnpm seed` no longer overwrites products** (`keepExisting`): it only adds missing ones; products are edited in the portal.
- **Storefront reads products from the API:** `lib/catalog-server.ts` `getLiveProducts()` (`use cache`, tag `catalog`, `cacheLife("minutes")`; `[]` if the API is unreachable, e.g. at build) → the store layout passes them to `<CatalogBoot>`, which `registerProducts()` into `lib/catalog.ts` (STYLES / COLORS / SIZES / POPULARITY, `getStyle`, `photoFor(color, slug)`, `galleryFor(color, slug)`, `colorsFor`, `skuFor`). The built-in data is only the fallback. `/api/revalidate` also purges the `catalog` tag for `/shop` paths. `/shop/[slug]` renders any live product (new slugs on demand); hidden / old styles redirect to one on sale.
- Verified locally end to end: edit + new product with an uploaded photo show on `/shop` and its product page, the photo is served as WebP through the site, a new SKU prices, and an edit reaches the page within seconds.

## Sales-account applications with documents (2026-11-04)

- **Who:** anyone can apply for a **Sales** account (`APPLICATION_ROLE`); admin / super admin are never applied for (only created by a super admin). No staff account exists until approval.
- **Flow:** `/admin/apply` (name, email, mobile, about, password + confirm) → `POST /v1/admin/auth/apply` (same reply for any email; staff emails get nothing; 3 per email per hour) emails an `apply` link (24 h) → `/admin/apply/continue` posts it to `POST …/apply/link` (verifies the email, status `documents`, sets the 2 h `es_adm_apply` cookie) → documents: `POST …/apply/documents/presign` (PDF / JPEG / PNG / WebP, ≤ 10 MB, ≤ 6 files) → PUT → `POST …/apply/documents { key, type: id_proof | address_proof | other, fileName }` (`DELETE …/apply/documents/:docId`) → `POST …/apply/submit` (needs an `id_proof`; status `pending`; every active admin / super admin is emailed `staff.application_received`).
- **Review** (`/admin/applications`, admins and super admins; sidebar badge `pendingApplications`): `GET /v1/admin/applications?status=pending|approved|declined|open`, `GET …/:id`, `GET …/:id/documents/:docId` (streamed, `no-store`, sandboxed CSP, audited), `POST …/:id/approve` (creates the Sales account with the password they chose and a verified email: they sign in directly), `POST …/:id/decline { reason }`. The applicant is emailed either way (`staff.application_decided`); declined applicants can apply again.
- **Storage:** documents are private under `staff-applications/<applicationId>/`; never public. Collection `staff_applications` (migration `20261104000001`: one open application per email).
- `/admin/request-access` now redirects to `/admin/apply` (old pending requests still show on the Staff page).
