# ØSwear Backend Build Plan

This plan turns `eswear-backend-architecture.md` into 22 tasks (T00–T21) to be done **in order**. Each task states:

- **Depends on**: the tasks that must be finished first.
- **Carry-in**: what earlier tasks built that this task uses. Read this before starting.
- **Goal / Scope / Out of scope**: what to build, and what to leave alone.
- **Done when**: acceptance criteria.
- **Screens unlocked**: what the Next.js frontend can wire up after this task.
- **Handoff → next tasks**: conventions, services and decisions this task creates that later tasks must use. Copy these into `docs/HANDOFF.md` when the task is done.

Stack (fixed): NestJS · TypeScript · MongoDB (Mongoose, Atlas replica set) · Redis + BullMQ · pnpm + Turborepo · Next.js frontend.

---

## How to keep continuity

1. **One source of truth for progress:** `docs/HANDOFF.md` in the repo. At the end of every task, append that task's handoff section (with any changes you made along the way) using the template at the bottom of this file.
2. **Start every task** by reading `eswear-backend-architecture.md`, `docs/HANDOFF.md` and the Carry-in list for the task.
3. **Never rename** a convention listed in a previous handoff without updating `HANDOFF.md` and every caller in the same task.
4. **Regenerate the API client** (`pnpm api:gen`) at the end of every task that adds or changes endpoints, so the frontend stays in sync.
5. **Each task ends green:** lint, typecheck, unit tests and e2e tests pass, and staging deploys (from T04 onward).

---

## Overview

```
Phase 0  Prep           T00 Decisions & accounts
Phase 1  Foundation     T01 Monorepo ─► T02 Core infra ─► T03 Outbox/queues/worker ─► T04 CI/CD + staging
Phase 2  Identity       T05 Notifications ─► T06 Auth ─► T07 Users, addresses, uploads
Phase 3  Commerce core  T08 Catalog & inventory ─► T09 Pricing & coupons ─► T10 Cart & wishlist ─► T11 Shipping
Phase 4  Orders         T12 Checkout & payments ─► T13 Fulfilment & order history ─► T14 Returns & refunds
Phase 5  Refill Plan    T15 Refill plan management ─► T16 Refill engine (worker)
Phase 6  Engagement     T17 Reviews ─► T18 Content, support, search ─► T19 Overview & back-in-stock
Phase 7  Launch         T20 Hardening ─► T21 Production launch
```

| Task | Name | Size | Depends on |
|---|---|---|---|
| T00 | Decisions & external accounts | S | — |
| T01 | Monorepo scaffold | S | T00 |
| T02 | Core infrastructure | M | T01 |
| T03 | Outbox, queues, worker, idempotency | M | T02 |
| T04 | CI/CD + staging environment | S | T03 |
| T05 | Notifications foundation | M | T04 |
| T06 | Authentication | L | T05 |
| T07 | Users, addresses, uploads | M | T06 |
| T08 | Catalog & inventory | L | T07 |
| T09 | Pricing, coupons, store credit | M | T08 |
| T10 | Cart & wishlist | M | T09 |
| T11 | Shipping & serviceability | M | T10 |
| T12 | Checkout & payments | L | T11 |
| T13 | Fulfilment & order history | L | T12 |
| T14 | Returns & refunds | M | T13 |
| T15 | Refill plan management | L | T14 |
| T16 | Refill engine (worker) | L | T15 |
| T17 | Reviews | M | T16 |
| T18 | Content, support, search | M | T17 |
| T19 | Overview & back-in-stock | S | T18 |
| T20 | Hardening & observability | M | T19 |
| T21 | Production launch | S | T20 |

Size: S ≈ 1–3 days, M ≈ 3–6 days, L ≈ 1–2 weeks (one developer).

---

## Phase 0 — Prep

### T00 · Decisions & external accounts

**Depends on:** —
**Carry-in:** `eswear-backend-architecture.md`, especially §11 "Open decisions". The screens file `Eswear_Screens.html`.

**Goal:** Remove every blocker that would stall coding later. Several of these take days of external approval, so start them first.

**Scope**
- **Pricing rules (blocks T09):** write down the final formula, with worked examples, for single, 3-pack, Refill, sale, coupon, Express, COD and store credit. Resolve the screen conflicts (3-pack "save 10%" vs 40% + 15%; Refill box ₹2,292 vs ₹3,822).
- **GST:** HSN code and rate slabs confirmed with your CA.
- **Returns policy (blocks T14):** the 60-night trial rules: worn returns, exchange vs refund, store credit option, pickup.
- **Refill payments (blocks T15):** Razorpay Subscriptions vs tokenised recurring charges; UPI AutoPay limits.
- **Review rule (blocks T17):** one review per user per product, or per order.
- **Accounts and keys (test mode first):**
  - Razorpay (test keys, webhooks secret, recurring payments enabled)
  - SMS + WhatsApp provider (MSG91 / Gupshup), with **DLT registration and SMS template approval** (required in India; can take a week or more)
  - WhatsApp Business templates (OTP, order confirmation, shipping)
  - Email provider (SES / Resend), with domain verification (SPF, DKIM)
  - Google OAuth client (web)
  - Shiprocket (API user, pickup address)
  - MongoDB Atlas (Mumbai), AWS (S3, ap-south-1), Redis (Upstash / ElastiCache), Sentry
- **Real lab data:** the actual test report and attenuation figures for `lab_results`.

**Out of scope:** any code.

**Done when:** a `docs/decisions.md` exists with every item answered (or explicitly marked "default assumed"), and all accounts have test credentials stored in a password manager.

**Handoff → next tasks**
- `docs/decisions.md` is the source for pricing (T09), returns (T14), Refill billing (T15) and reviews (T17).
- Credentials list for `.env.example` (T01) and the secret manager (T04).
- Provider choices decide which adapter to build in T05 (SMS / WhatsApp / email) and T11 (shipping).

---

## Phase 1 — Foundation

### T01 · Monorepo scaffold

**Depends on:** T00
**Carry-in:** provider choices and the env variable list from T00. Repo layout from architecture §2.

**Goal:** An empty but runnable monorepo with the frontend inside it.

**Scope**
- pnpm workspaces + Turborepo (`turbo.json` with `dev`, `build`, `lint`, `typecheck`, `test` pipelines).
- `apps/web`: move the existing Next.js frontend in, unchanged.
- `apps/server`: NestJS app with two entry points, `main.api.ts` and `main.worker.ts` (worker just logs "started" for now).
- `packages/shared`, `packages/api-client` (empty), `packages/tsconfig`, `packages/eslint-config`.
- `infra/docker-compose.yml`: MongoDB **single-node replica set** (`rs0`), Redis and Mailpit.
- `.env.example` with every variable from T00 (empty values).
- Prettier, ESLint, Husky and lint-staged; strict TypeScript.

**Out of scope:** database code, any endpoints.

**Done when:** `pnpm i && docker compose up -d && pnpm dev` starts the web app, the API (port 4000) and the worker; `pnpm lint && pnpm typecheck` pass.

**Screens unlocked:** none.

**Handoff → next tasks**
- Commands: `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`.
- Ports: web 3000, API 4000, Mongo 27017 (`rs0`), Redis 6379, Mailpit 8025.
- Import aliases: `@eswear/shared`, `@eswear/api-client`.
- Next.js rewrite `/api/*` → `http://localhost:4000/*` is added here (so the frontend calls same-origin from day one).

---

### T02 · Core infrastructure

**Depends on:** T01
**Carry-in:** the running monorepo, ports and aliases from T01.

**Goal:** All shared building blocks that every module will use, so no module reinvents them.

**Scope**
- **Config:** zod-validated env loading; the app refuses to start on missing or invalid config.
- **Logger:** pino with request IDs (`x-request-id`), pretty in dev, JSON in prod.
- **Mongo:** Mongoose connection (`autoIndex: false` in prod), `MongoTx.run(async (session) => …)` transaction helper with retry on transient errors, `CountersService.next(name)`.
- **migrate-mongo** set up under `apps/server/migrations`, with a `pnpm migrate` script.
- **Redis** client module.
- **Errors:** `AppException(code, httpStatus, message, fields?)`, a global exception filter producing `{ code, message, fields }`, and an `ErrorCode` enum in `packages/shared`.
- **Validation:** `nestjs-zod` (zod DTOs, `ZodValidationPipe`) wired to OpenAPI.
- **OpenAPI:** generated at `/docs` and written to `docs/api/openapi.json`; `pnpm api:gen` builds `packages/api-client` from it.
- **Money:** `Paise` type, `formatINR(paise)`, `percentOf(paise, pct)` with defined rounding, in `packages/shared`.
- **Pagination:** shared `{ items, page, pageSize, total }` response type and query schema.
- **Security baseline:** helmet, cookie-parser, origin check for mutating requests, `trust proxy`.
- **Health:** `GET /health` (process up) and `GET /ready` (Mongo + Redis reachable).
- **Testing:** Jest unit setup; e2e setup with `mongodb-memory-server` **in replica-set mode** and a Redis test container; a `createTestApp()` helper.

**Out of scope:** domain modules.

**Done when:** `/health` and `/ready` respond; an e2e test runs a `MongoTx.run` transaction that rolls back on error; OpenAPI and the api-client generate.

**Screens unlocked:** none.

**Handoff → next tasks**
- Every write that touches more than one document uses `MongoTx.run(session => …)` and passes `session` to every query.
- Throw `AppException(ErrorCode.X, …)`; add new codes to `packages/shared/src/errors.ts`.
- DTOs are zod schemas in `packages/shared/src/schemas/<module>.ts`, reused by the frontend.
- All money is `Paise` (integers). Only `formatINR` produces display strings.
- New indexes are added as migrations, never with `autoIndex`.
- Use `createTestApp()` in e2e tests.

---

### T03 · Outbox, queues, worker, idempotency, rate limiting

**Depends on:** T02
**Carry-in:** `MongoTx`, logger, Redis, `AppException`, test harness from T02.

**Goal:** Reliable background processing and the safety primitives that checkout and payments will rely on.

**Scope**
- **BullMQ** module: `QueueName` enum, `QueueService.add(queue, job, opts)`, default retries with exponential backoff, dead-letter handling and logging.
- **Outbox:** `outbox_events` collection; `OutboxService.add(session, { type, payload })` (must be called inside a transaction); `outbox.relay` in the worker claims pending events with `findOneAndUpdate` every second and dispatches them to handlers.
- **Event registry:** event type names and payload types in `packages/shared/src/events.ts`; `@OutboxHandler('EventName')` decorator for worker handlers.
- **Scheduler:** a cron registration helper on BullMQ repeatable jobs (`@Schedule('refill.lock', '0 2 * * *', { tz: 'Asia/Kolkata' })`).
- **Idempotency:** `idempotency_keys` collection (TTL 24 h); `@Idempotent()` interceptor that reads the `Idempotency-Key` header and replays the stored response.
- **Rate limiting:** Redis sliding-window limiter, `@RateLimit({ key: 'ip'|'user'|'body.field', limit, windowSec })`.
- **Webhook intake:** `webhook_events` collection (unique `{provider, eventId}`, TTL 180 days) and a raw-body helper for signature checks.
- Worker module boots the relay, processors and schedules.

**Out of scope:** concrete business events (they arrive with their modules).

**Done when:** e2e test: an event written in a committed transaction is handled once; an event written in a rolled-back transaction is never handled; duplicate idempotency keys replay the first response; the rate limiter returns `429` with `RATE_LIMITED`.

**Screens unlocked:** none.

**Handoff → next tasks**
- Side effects (emails, shipments, cache refresh, revalidation) never run inside the request. Write an outbox event in the same transaction and handle it in the worker.
- Handlers must be idempotent (they can run more than once).
- Use `@Idempotent()` on any endpoint that charges money or creates orders.
- Use `@RateLimit` on any endpoint that sends messages or checks credentials.
- Webhooks: store first in `webhook_events`, then enqueue; reply 200 quickly.

---

### T04 · CI/CD + staging environment

**Depends on:** T03
**Carry-in:** commands from T01; migrations and health checks from T02; API and worker processes from T03.

**Goal:** Every later task deploys to staging automatically, so integration problems show up early.

**Scope**
- Dockerfile for `apps/server` (one image; start command picks `api` or `worker`).
- GitHub Actions: lint → typecheck → unit → e2e → build → `pnpm migrate` → deploy `api` + `worker` to staging; deploy `apps/web` to staging (Vercel preview or container).
- Staging Atlas cluster, Redis, S3 bucket, Sentry project; secrets in the host's secret manager.
- Staging URL: e.g. `staging.eswear.in` (web) with `/api` rewrite to the staging API.

**Out of scope:** production.

**Done when:** merging to `main` deploys staging; `/ready` is green on staging; the worker shows "relay running" in logs.

**Screens unlocked:** none (but the frontend now has a live staging API).

**Handoff → next tasks**
- Every task's Definition of Done now includes "deployed and verified on staging".
- New env vars must be added to `.env.example`, the config schema (T02) and the staging secrets in the same PR.
- Migrations run automatically on deploy, so they must be safe to run twice.

---

## Phase 2 — Identity

### T05 · Notifications foundation

**Depends on:** T04
**Carry-in:** queues, outbox and rate limiting (T03); provider accounts and approved templates (T00); config pattern (T02).

**Goal:** One way to send email, SMS and WhatsApp, needed for OTPs in T06 and for every order message later.

**Scope**
- Provider interfaces: `EmailProvider`, `SmsProvider`, `WhatsAppProvider`; real adapters for the T00 providers and dev adapters (Mailpit for email, console log for SMS/WhatsApp).
- `NotificationsService.send({ userId?, to, template, channels, data, critical? })` → enqueues to the `notifications` queue.
- Templates folder (`modules/notifications/templates/`), each with email (subject + HTML + text), SMS (DLT template ID + variables) and WhatsApp (template name + variables).
- `notification_log` collection (TTL 180 days).
- Channel fallback: SMS → WhatsApp for OTP when SMS fails.
- `critical` messages (OTP, order confirmation) ignore marketing preferences; others check user preferences (wired in T07).

**Out of scope:** user preference storage (T07); specific order templates (added in T12/T13).

**Done when:** a test command sends an OTP template to Mailpit and to the console SMS adapter; the log entry is written; a failing provider is retried.

**Screens unlocked:** none directly.

**Handoff → next tasks**
- Never call a provider directly. Always `NotificationsService.send(...)`.
- New templates go in `templates/` with all channels defined; SMS ones need a DLT-approved template ID first (check T00 list).
- Template keys so far: `otp.signup`, `otp.reset`. Later tasks add `order.confirmed`, `order.shipped`, etc.

---

### T06 · Authentication

**Depends on:** T05
**Carry-in:** `NotificationsService` and OTP templates (T05); `@RateLimit`, Redis (T03); `AppException`, zod DTOs (T02); Google OAuth client (T00).

**Goal:** All sign-up, login and session flows in screens A1–A4, L1, 03-L and 04-L.

**Scope**
- `users` collection (base fields: email, phone, verification timestamps, passwordHash, googleId, first/last name) with unique sparse indexes (migration).
- OTP: `POST /auth/otp/send` and `POST /auth/otp/verify`. Hashed 6-digit code in Redis (`otp:{purpose}:{target}`, TTL 10 min, 3 attempts); returns `signupToken` / `resetToken` (short-lived signed JWT).
- `POST /auth/signup` (token + password, password rules from A4), `POST /auth/login` (email or +91 phone + password; "keep me logged in"), `POST /auth/google` (verify ID token; create or link user).
- `POST /auth/password/forgot` → OTP, `POST /auth/password/reset`.
- Sessions: 15-min access JWT + rotating refresh token in httpOnly `SameSite=Lax` cookies (`es_at`, `es_rt`); `refresh_tokens` collection with family-based reuse detection; `POST /auth/refresh`, `POST /auth/logout`.
- `SessionGuard`, `OptionalSessionGuard`, `@CurrentUser()` returning `AuthUser { id, email?, phone?, firstName? }`.
- `GET /me` (minimal profile for the header: name, initials).
- Rate limits: OTP send (3 per target per 10 min, 10 per IP per hour), login (per identifier + IP).
- Name prefill helper for A5 (parse email local part) returned on signup.

**Out of scope:** profile editing, addresses (T07).

**Done when:** e2e covers email signup, phone signup, Google signup, login, wrong password, OTP wrong 3 times, refresh rotation, reuse detection, logout, forgot/reset.

**Screens unlocked:** A1, A2, A2b, A3, A4, L1, header signed-in/out state (01, 01b), login modals 03-L and 04-L (frontend resumes the pending action after login).

**Handoff → next tasks**
- Protect customer routes with `@UseGuards(SessionGuard)` and read the user with `@CurrentUser()`. Public pages that personalise use `OptionalSessionGuard`.
- All customer routes live under `/v1/me/*`.
- Phone numbers are stored in E.164 (`+91XXXXXXXXXX`); use the shared `normalizePhone()`.
- The `users` collection is owned by the **users** module from T07 on; auth calls `UsersService` rather than querying it directly (move the model in T07).

---

### T07 · Users, addresses, uploads

**Depends on:** T06
**Carry-in:** `users` model, `SessionGuard`, `@CurrentUser()` (T06); notification preference hook (T05); S3 staging bucket (T04).

**Goal:** Profile, onboarding and address book (A5, A5b, A6, 06b, 06e) plus file uploads.

**Scope**
- Move the `users` model into the **users** module; `UsersService` (getById, update, etc.) used by auth.
- `PATCH /me/profile` (name, dob, email for phone users), `PATCH /me/fit` (size, inseam, phoneCarry), `PATCH /me/notification-prefs`, `POST /me/password` (change password).
- Wire `NotificationsService` to respect `notificationPrefs` for non-critical messages.
- Addresses embedded in `users.addresses`: list, create, update, delete, set default; validate Indian PIN (6 digits) and state list (shared enum); store `location` and `placeId` from Google when given; max 10 per user.
- `AddressesService.getSnapshot(userId, addressId)` for orders.
- Uploads: `POST /uploads/presign` (`kind: 'avatar'|'review_photo'`, content type and size limits) → S3 presigned PUT; `StorageService.signedGetUrl(key)`. Avatar set via `PATCH /me/profile { avatarKey }`; worker job `images.process` resizes it.

**Out of scope:** saved tips (T18), store credit display (T09).

**Done when:** e2e covers profile edits, fit prefs, address CRUD with default switching, presign + avatar update.

**Screens unlocked:** A5, A5b, A6, A7 (welcome; coupon applied later in T09), 06b Profile, 06e Addresses, 06g Sign out.

**Handoff → next tasks**
- Get a shipping address for an order **only** through `AddressesService.getSnapshot()`; orders store the snapshot, never a reference.
- State and PIN validation live in `packages/shared` and are reused by checkout (T12).
- Upload flow for any file: presign → browser PUT to S3 → send `key` back → worker processes. Reviews (T17) reuse this.

---

## Phase 3 — Commerce core

### T08 · Catalog & inventory

**Depends on:** T07
**Carry-in:** migrations, `MongoTx`, outbox (T02–T03); storage for images (T07); revalidation needs the Next.js secret (T04 env).

**Goal:** Products, variants, sales and stock, with safe stock operations that checkout will rely on.

**Scope**
- `products` with embedded `variants`, `colors`, `images`, `accordions` and a `rating` summary field (filled in T17).
- SKU format: `{SBB|STR|SLB|ACC}-{inseam}-{COLOUR}-{SIZE}`, e.g. `SBB-5-BLK-M`.
- `sale_events` with `SaleService.activeSaleFor(productId, at)`; worker cron `sales.expire`.
- `inventory` (onHand, reserved, available, committedRefill, lowStockThreshold) and `stock_movements`.
- `InventoryService`: `reserve(session, orderId, items)` (conditional `$inc`, all-or-nothing), `commit(session, orderId)`, `release(session, orderId)`, `restock(session, sku, qty, reason)`; `stock_reservations` collection. Emits `VariantRestocked` via outbox when `available` goes from 0 to >0.
- Public API: `GET /products` (filters inseam, colour, size, pack; sort popular/price/new), `GET /products/:slug` (variants with stock state `in_stock | low (≤10) | out_of_stock`, active sale with `endsAt`).
- Redis cache for product list and detail, invalidated by events.
- `RevalidationService.revalidate(paths[])` → Next.js revalidate endpoint (worker queue `next.revalidate`).
- Seed script: Shield Trunk 3", Shield Boxer Brief 5", Shield Long Brief 7" × 4 colours × 5 sizes, the wash bag accessory, images, starting stock.
- `scripts/adjust-stock` CLI (until an admin portal exists).

**Out of scope:** prices with discounts (T09), search (T18).

**Done when:** e2e: concurrent reservations for the last unit (only one succeeds), commit and release math, sale window boundaries, product endpoints match screen 02/03 data.

**Screens unlocked:** 01 product strip, 02 Shop, 03 Product (without the computed cart price), 03c sale banner and image viewer.

**Handoff → next tasks**
- **Never change stock fields directly.** Use `InventoryService` inside the caller's transaction.
- Variant lookups: `CatalogService.getVariants(skus[])` returns product + variant + MRP; use it in pricing, cart and orders.
- Product display data on orders is snapshotted at order time (name, colour, inseam, size).
- Event `VariantRestocked { sku }` exists for back-in-stock (T19).
- Call `RevalidationService` (through the queue) whenever something on a public page changes.

---

### T09 · Pricing, coupons, store credit

**Depends on:** T08
**Carry-in:** pricing rules and GST decision (T00 `docs/decisions.md`); `CatalogService.getVariants`, `SaleService` (T08); money helpers (T02).

**Goal:** One pricing engine that every screen trusts.

**Scope**
- `PricingService.quote({ userId?, lines[], couponCode?, delivery?, paymentMethod?, useStoreCredit? }) → Quote`:
  - per line: MRP, sale discount, plan discount (Refill / pack), coupon share, line total, GST (rate by HSN + per-piece price, inclusive breakdown);
  - totals matching the cart summary rows on screens 04/04b (Subtotal MRP, Sale discount, Refill Plan extra, Delivery, COD fee, Store credit, Total);
  - `youSave` amounts and percent labels used on product cards, wishlist and cart.
- `GET /pricing/preview?sku&purchaseType` for the product page price box (one-time vs Refill).
- `coupons` + `coupon_redemptions`: `CouponsService.validate(code, userId, quote)` and `redeem(session, …)`; rules: percent/flat, min order, max discount, first-order-only, per-user limit, global limit, Refill exclusion, date window.
- `WELCOME10` coupon created on signup (hook into T06/T07 signup event).
- Store credit: `store_credit_entries` ledger + cached `users.storeCreditPaise`; `StoreCreditService.balance / credit(session) / debit(session)`; `GET /me/store-credit`.
- **Golden tests:** one test per worked example in `docs/decisions.md`, plus the totals shown on the screens (₹4,696 → ₹2,491 example, once the rule is confirmed).

**Out of scope:** delivery ETAs (T11), charging money (T12).

**Done when:** all golden tests pass; rounding never makes line totals and grand total disagree.

**Screens unlocked:** 03 price box (one-time vs Refill), 03c sale pricing, A7 welcome coupon.

**Handoff → next tasks**
- **Only `PricingService.quote` computes prices.** Cart, checkout, wishlist, Refill boxes and reorder all call it; nothing else does arithmetic on prices.
- Orders store the full `Quote` lines and totals as their price snapshot.
- Coupon redemption and store credit debit happen **inside** the payment-confirmation transaction (T12), never at cart time.
- Delivery fee and COD fee come in as quote inputs; T11 provides the options.

---

### T10 · Cart & wishlist

**Depends on:** T09
**Carry-in:** `PricingService.quote`, `CouponsService.validate` (T09); `CatalogService.getVariants`, stock states (T08); `SessionGuard` (T06).

**Goal:** Server-side cart and wishlist for signed-in users (screens 04, 03b).

**Scope**
- `carts` (one per user): items with `purchaseType: single|pack3|refill`, `refillFrequencyMonths`, `qty`, `picks[]` (1 SKU, or 3 for a mixed-colour 3-pack).
- `GET /cart` (items + live quote + stock warnings), `POST /cart/items`, `PATCH /cart/items/:id` (qty, frequency, picks), `DELETE /cart/items/:id`, `POST/DELETE /cart/coupon`.
- Validation: variant active, stock available for the requested qty (soft check; the real reservation is in checkout), COD not shown for Refill items.
- Header cart count from `GET /me` or `GET /cart/count`.
- Wishlist: `wishlist_items` (unique `{userId, sku}`), `GET/POST/DELETE /me/wishlist`, `POST /me/wishlist/:id/notify` (sets `notifyOnRestock`), `POST /me/wishlist/add-all-to-cart`, `POST /cart/items/:id/move-to-wishlist`, share link `POST /me/wishlist/share` + `GET /wishlists/shared/:token`.
- `CartService.toCheckoutLines(userId)` and `CartService.clear(session, userId)` for checkout.

**Out of scope:** guest carts (the screens require login before add-to-cart).

**Done when:** e2e: add/update/remove, mixed 3-pack, coupon apply/remove, move to wishlist and back, add-all-to-cart with an out-of-stock item, share link.

**Screens unlocked:** 04 Cart, 03b Wishlist, 03 "Add to cart" and "Saved", header counts.

**Handoff → next tasks**
- Checkout reads the cart **only** via `CartService.toCheckoutLines()` and clears it via `CartService.clear(session, …)` inside the payment transaction.
- The cart is never trusted for prices; checkout re-quotes.
- `notifyOnRestock` flags are ready for T19.

---

### T11 · Shipping & serviceability

**Depends on:** T10
**Carry-in:** Shiprocket account and pickup address (T00); address model and PIN validation (T07); quote accepts delivery fee (T09).

**Goal:** PIN-based delivery options and the shipping integration that fulfilment will use.

**Scope**
- Shiprocket client with token caching (Redis), retry and a mock adapter for dev/tests.
- `GET /shipping/serviceability?pin=` and `GET /checkout/delivery-options?pin=` → `[{ method: 'standard'|'express', fee, etaFrom, etaTo, codAvailable }]` (Standard free, Express ₹99, per `docs/decisions.md`). Cached per PIN for 6 hours.
- `ShippingService.createShipment(order)` and `ShippingService.track(awb)` (used in T13).
- `POST /webhooks/shiprocket`: verify token, store in `webhook_events`, enqueue `webhooks.shiprocket` (processor finished in T13).
- Package weight/dimension defaults per product kind.

**Out of scope:** creating shipments from real orders (T13).

**Done when:** serviceability works on staging against Shiprocket test mode; ETA dates match the format on screen 04b.

**Screens unlocked:** 04b delivery section (Standard / Express with dates), PIN check.

**Handoff → next tasks**
- Checkout must call `deliveryOptions(pin)` and pass the chosen fee into `PricingService.quote`.
- `codAvailable` from serviceability plus the "no COD on Refill" rule decides whether COD is offered.
- `ShippingService.createShipment` and the Shiprocket webhook processor are ready to be completed in T13.

---

## Phase 4 — Orders

### T12 · Checkout & payments

**Depends on:** T11
**Carry-in:** `CartService.toCheckoutLines/clear` (T10); `PricingService.quote`, `CouponsService.redeem`, `StoreCreditService.debit` (T09); `InventoryService.reserve/commit/release` (T08); `AddressesService.getSnapshot` (T07); `deliveryOptions` (T11); `@Idempotent`, outbox, webhooks intake (T03); Razorpay test keys (T00).

**Goal:** Take payment safely and create orders (screens 04b, 04c), for one-time purchases.

**Scope**
- `orders` collection (schema from architecture §6), `counters` for `ES-#####`, `OrdersService.createPending(session, …)`, `OrdersService.markPaid(session, …)`.
- `POST /checkout` (`@Idempotent`): re-quote, validate address/PIN/delivery/payment method, **transaction**: create order (`pending_payment`) + reserve stock (15 min) + outbox `OrderCreated`; then create the Razorpay order and return `{ orderId, number, razorpay: { orderId, amount, key } }`.
- COD path: no Razorpay; order goes straight to `paid` with `payment.method = 'cod'` and the ₹49 fee (if allowed).
- `payments` collection; `POST /webhooks/razorpay` (signature check, dedupe, enqueue).
- Worker processor for `payment.captured`: **transaction**: order → `paid` + timeline, `InventoryService.commit`, `CouponsService.redeem`, `StoreCreditService.debit`, `CartService.clear`, outbox `OrderPaid`.
- `payment.failed`: mark payment failed; order stays `pending_payment` until expiry; allow retry with the same order.
- Cron `reservations.expire`: release stock, order → `expired`.
- `GET /checkout/:orderId/status` for the frontend to poll after Razorpay returns.
- Saved payment methods: `GET/DELETE /me/payment-methods` (Razorpay customer + tokens; no card data stored).
- **Refill items are blocked** in this task with `ErrorCode.REFILL_CHECKOUT_UNAVAILABLE` (behind a feature flag) until T15.

**Out of scope:** emails, invoices, shipments (T13); Refill mandates (T15).

**Done when:** e2e (Razorpay mocked): happy path, duplicate webhook, double-click checkout (same idempotency key), payment failed then retried, reservation expiry, last-unit race, COD. Staging: a real test-mode UPI and card payment.

**Screens unlocked:** 04b Checkout (payment), 04-L, 04c Order success (with polling), 06f Payment (saved methods).

**Handoff → next tasks**
- **The webhook is the source of truth for payment**, never the browser callback.
- `OrderPaid { orderId }` is the event T13 builds on (notifications, invoice, shipment).
- Order statuses and the `timeline` array are the only way to change order state: use `OrdersService.transition(session, orderId, toStatus, note?)`, which validates allowed transitions.
- `OrdersService.createPending` + `markPaid` will be reused by Refill renewals (T16), so keep them independent of the cart.
- Feature flag `REFILL_CHECKOUT_ENABLED` is off.

---

### T13 · Fulfilment & order history

**Depends on:** T12
**Carry-in:** `OrderPaid` event and `OrdersService.transition` (T12); `ShippingService.createShipment/track` and webhook intake (T11); `NotificationsService` (T05); `StorageService` (T07).

**Goal:** Everything that happens after payment, and the customer's order history (06c, 04c buttons).

**Scope**
- `OrderPaid` handlers: confirmation notification (`order.confirmed` on email, SMS, WhatsApp); invoice PDF (GST invoice number series, line GST breakdown) → S3 → `order.invoice`; create Shiprocket shipment → `order.shipment`.
- Shiprocket webhook processor: map courier statuses to `shipped`, `out_for_delivery`, `delivered`; add timeline entries; send `order.shipped`, `order.out_for_delivery`, `order.delivered` notifications.
- Customer API: `GET /me/orders?type=all|refill|one_time|returns&page`, `GET /me/orders/:id` (items, totals, address, payment display, timeline, tracking URL), `GET /me/orders/:id/invoice` (signed URL), `POST /me/orders/:id/reorder` (adds lines back to cart via `CartService`, re-priced).
- Emit `OrderDelivered` (used by reviews for "verified buyer" in T17 and by Refill in T16).

**Out of scope:** returns (T14).

**Done when:** staging: test order → confirmation email/SMS → invoice downloadable → shipment visible in Shiprocket → simulated webhook updates the timeline.

**Screens unlocked:** 04c "Track order" and "Download invoice", 06c Order history, 06 recent orders.

**Handoff → next tasks**
- `OrderDelivered { orderId, userId, productIds }` event exists.
- Invoice numbering lives in `CountersService` (`invoice` counter); credit notes for refunds will use the same series rules (T14).
- New notification templates: `order.confirmed`, `order.shipped`, `order.out_for_delivery`, `order.delivered`.

---

### T14 · Returns & refunds

**Depends on:** T13
**Carry-in:** returns policy (T00); order timeline + `OrderDelivered` (T13); `StoreCreditService.credit` (T09); `InventoryService.restock` (T08); Razorpay client (T12).

**Goal:** The 60-night wear trial and refunds.

**Scope**
- `returns` collection; `POST /me/orders/:id/returns` (items, reason; checks the 60-night window from delivery date); `GET` returns in order history (`type=returns`).
- Return pickup via Shiprocket reverse shipment.
- On receipt (Shiprocket webhook or `scripts/mark-return-received`): `InventoryService.restock` (if resellable per policy), refund via Razorpay (`payments.refunds`) or `StoreCreditService.credit`, order → `returned` / `partially_returned`, credit note.
- Razorpay `refund.processed` webhook handling.
- Notifications: `return.requested`, `return.pickup_scheduled`, `return.refunded`.

**Out of scope:** exchanges, unless T00 decided they are in v1.

**Done when:** e2e: request inside and outside the window, partial return, refund to source, refund to store credit.

**Screens unlocked:** 06c "Returns" tab and status badges; footer "Returns & exchanges" policy content.

**Handoff → next tasks**
- Refunds go only through `PaymentsService.refund(paymentId, amount, reason)`.
- Restocks from returns emit `VariantRestocked` automatically (via `InventoryService`).

---

## Phase 5 — Refill Plan

### T15 · Refill plan management

**Depends on:** T14
**Carry-in:** checkout and the `REFILL_CHECKOUT_UNAVAILABLE` flag (T12); Refill billing decision (T00); `PricingService.quote` with Refill discount (T09); `AddressesService` (T07); `OrdersService` (T12).

**Goal:** Customers can buy and manage a Refill Plan (06r, 06j, 06k, Refill card on 06).

**Scope**
- `refill_plans`, `refill_boxes`, `mandates` collections and indexes.
- Checkout with Refill items: create the Razorpay subscription or recurring token/mandate along with the first payment; on `OrderPaid` for a Refill order, create the plan, attach the mandate, mark the first box delivered-via-order and generate the next 3 scheduled boxes (`scheduledFor`, `locksAt = scheduledFor − 3 days`). Turn on `REFILL_CHECKOUT_ENABLED`.
- Customer API:
  - `GET /me/refill` (plan, next box with lock date, upcoming boxes, past boxes, per-box quote, savings)
  - `PUT /me/refill/next-box` (per-pair colour/inseam/size; add/remove pairs; rejected after `locksAt`)
  - `PATCH /me/refill/frequency` (2/3/4/6 months; recalculates scheduled boxes)
  - `POST /me/refill/boxes/:id/skip` (reason), `/delay` (≤ 8 weeks), `/undo`
  - `POST /me/refill/pause` (1–3 months), `/resume`, `/cancel` (reason; cancels mandate)
  - `PATCH /me/refill/address`, `PATCH /me/refill/payment` (new mandate)
- `RefillService.quoteBox(planId)` built on `PricingService.quote`.
- COD blocked for Refill (already in T11/T12 rules).

**Out of scope:** automatic charging and shipping of boxes (T16); "Ship now" (T16).

**Done when:** e2e: buy a Refill 3-pack → plan with 3 upcoming boxes; edit before and after lock; frequency change; skip/undo; delay limit; pause/resume; cancel.

**Screens unlocked:** 06r Refill Plan, 06j Edit box, 06k Skip next, Refill card on 06 (except Ship now), 03 Refill option at checkout.

**Handoff → next tasks**
- Box state transitions only through `RefillService.transitionBox(session, boxId, to)`.
- The plan's `items` are the template for future boxes; the box gets an `items` snapshot when it locks (T16).
- `mandates` hold everything T16 needs to charge without the customer present.

---

### T16 · Refill engine (worker)

**Depends on:** T15
**Carry-in:** plans, boxes, mandates and `transitionBox` (T15); `OrdersService.createPending/markPaid` (T12); fulfilment on `OrderPaid` (T13); `InventoryService` (T08); scheduler (T03); notifications (T05).

**Goal:** Boxes charge and ship themselves on time.

**Scope**
- Cron `refill.generate` (daily): every active plan always has 3 future boxes.
- Cron `refill.lock` (02:00 IST): `scheduled` boxes with `locksAt ≤ now` → `locked`; snapshot items.
- Cron `refill.charge` (06:00 IST): `locked` boxes with `scheduledFor ≤ today` → `charging` → charge via mandate → on success create the order (`type: 'refill'`) through `OrdersService`, reserve and commit stock, → `charged`; the existing `OrderPaid` handlers then send, invoice and ship.
- Failures: retry 3 times over 72 hours; notify (`refill.payment_failed`); then plan → `payment_failed` with an "update payment" link.
- `POST /me/refill/ship-now` (`@Idempotent`): charge immediately, create the order, reset the cycle from today; blocked while a box is in transit.
- Cron `refill.reminder`: 5 days before `scheduledFor`, if `refillReminders` is on (`refill.reminder` template with an "edit box" link).
- `inventory.committedRefill`: recomputed for the next wave of locked/scheduled boxes.
- Box status follows its order: `shipped`, `delivered` (listen to order events).
- Plan stats: `boxesDelivered`, `savedPaise` updated on delivery.

**Out of scope:** admin views of plans.

**Done when:** e2e with a fake clock: full cycle scheduled → locked → charged → order → delivered; failed charge retries then plan pauses; ship-now resets dates; reminder sent once. Staging: a test-mode recurring charge.

**Screens unlocked:** 06h Ship now, 06i Box on its way, upcoming/past boxes with invoices, "Saved on your plan".

**Handoff → next tasks**
- `OrderDelivered` now fires for Refill orders too.
- Plan stats are ready for the overview (T19).
- All Refill crons are idempotent and safe to re-run after a crash.

---

## Phase 6 — Engagement

### T17 · Reviews

**Depends on:** T16
**Carry-in:** review rule (T00); upload flow (T07); `OrderDelivered` and order lookups (T13); `products.rating` field and `RevalidationService` (T08); `@RateLimit` (T03).

**Goal:** Reviews on home, product and reviews pages (01c, 01c-2, 01d, 05r).

**Scope**
- `reviews`, `review_votes`, `review_reports` collections and indexes.
- `POST /reviews` (login required; rating required; title + body ≥ 20 chars; size/inseam/colour bought; fit; up to 3 photo keys; display name "Marcus K." and city from profile) → `pending`. `verified = true` if the user has a delivered order containing the product.
- `GET /reviews?productId&rating&size&inseam&photos&sort&page` (10 per page), `GET /reviews/summary` (avg, count, histogram, true-to-size %), `GET /reviews/top` (6: approved, with text, highest rated then newest).
- `POST /reviews/:id/helpful`, `POST /reviews/:id/report` (once per user).
- Moderation: `scripts/moderate-reviews` (list pending, approve, reject).
- On approval: worker `ratings.recompute` updates `products.rating`, refreshes Redis caches, revalidates home, product and reviews pages.
- Photo processing via `images.process`.

**Out of scope:** moderation UI (admin portal later).

**Done when:** e2e: submit → pending (not visible) → approve → visible with verified tag; filters and pagination; helpful/report once per user; summary math.

**Screens unlocked:** 01c, 01c-2, 01d, 05r, product rating line on 03.

**Handoff → next tasks**
- `products.rating` is always derived. Never write it from anywhere except `ratings.recompute`.

---

### T18 · Content, support, search

**Depends on:** T17
**Carry-in:** real lab data (T00); `users.savedTipIds` (T07 model); notifications (T05); caching and revalidation (T08); `@RateLimit` (T03).

**Goal:** Remaining public content and forms (05, 05b, 05c, 05d, 06d, footer, header search).

**Scope**
- `tips`, `faqs`, `lab_results`, `lab_reports` collections + seed scripts with real content.
- `GET /tips?category=` (featured first), `GET /tips/:slug`, `POST/DELETE /me/tips/:id/save`, saved filter.
- `GET /faqs?page=science|general`, `GET /lab-results`, `GET /lab-reports/:id` (signed S3 URL).
- `POST /contact` (rate-limited, honeypot field) → `contact_messages` + confirmation copy to the sender (`contact.received`) + internal email to `sales@eswear.in`.
- `POST /newsletter` (double opt-in email, consent timestamp, unsubscribe link).
- Search: Atlas Search index on products, FAQs and tips (migration); `GET /search?q=` grouped results; local fallback with `$text`.

**Out of scope:** a CMS (content is seeded via scripts for now).

**Done when:** all endpoints on staging; contact form round-trip email works; search returns products for "boxer", "5 inch", "navy".

**Screens unlocked:** 05 Science (lab table, FAQs, report download), 05b About, 05c/05d Contact, 06d Exposure tips, header search, footer newsletter.

**Handoff → next tasks**
- Content changes require `scripts/seed-content` + revalidation until an admin/CMS exists.

---

### T19 · Overview & back-in-stock

**Depends on:** T18
**Carry-in:** `VariantRestocked` (T08); `notifyOnRestock` (T10); Refill plan stats (T16); orders (T13); tips (T18).

**Goal:** The customer portal home (06) and back-in-stock emails.

**Scope**
- `GET /me/overview`: Refill card (status, next ship date, lock date, days to go, actions allowed), "Your drawer" (pairs owned, saved on plan, pairs older than 12 months warning), recent 3 orders, 3 tips.
- `stock-alerts` handler on `VariantRestocked`: email users with `notifyOnRestock` for that SKU if `backInStock` is enabled; clear the flag; dedupe within 24 hours.
- Wishlist stock labels ("Only 9 left", "Out of stock · back Nov 6" using an optional `restockEta` on inventory).

**Done when:** e2e for overview shape; restock of an out-of-stock SKU emails exactly once.

**Screens unlocked:** 06 Customer portal overview, 03b stock messages and "Notify me".

**Handoff → next tasks**
- Every customer-facing screen in the design now has a backend. The next tasks only harden and launch.

---

## Phase 7 — Launch

### T20 · Hardening & observability

**Depends on:** T19
**Carry-in:** everything above; the `HANDOFF.md` log.

**Goal:** Production-ready reliability and security.

**Scope**
- Security review: auth cookies, CSRF/origin checks, rate limits on every sensitive route, webhook signatures, input size limits, presign restrictions, dependency audit, secrets audit.
- DPDP Act basics: privacy policy alignment, marketing consent, `GET /me/export`, `DELETE /me` (anonymise orders, keep invoices for tax).
- Observability: Sentry on api and worker, structured logs shipped to a log store, alerts for failed jobs, webhook failures, Refill charge failures, reservation expiry spikes, `/ready` failures.
- Performance: Mongo index review (`explain` on hot queries), load test checkout and product pages (k6), Redis cache hit rates.
- Backups: Atlas continuous backup + a tested restore.
- Runbooks in `docs/runbooks/`: failed payment webhook, stuck Refill box, refund manually, stock correction, review moderation.

**Done when:** checklist complete; load test meets targets (e.g. product page p95 < 200 ms API, checkout p95 < 800 ms); restore tested.

**Handoff → next tasks**
- Runbooks are the ops manual until the admin portal exists.

---

### T21 · Production launch

**Depends on:** T20
**Carry-in:** staging setup (T04); runbooks and alerts (T20); live credentials (T00, switched from test to live).

**Goal:** Go live on eswear.in.

**Scope**
- Production Atlas (M10+, Mumbai), Redis, S3, Sentry; secrets; production deploy pipeline with manual approval.
- Switch Razorpay, SMS/WhatsApp, email and Shiprocket to live keys; register production webhooks.
- Seed production catalog, inventory and content; create launch coupons.
- DNS, SSL, Next.js production deploy; redirect old Hostinger pages to new URLs (keep SEO).
- Smoke test with real money: UPI, card, COD, Refill purchase, refund.
- Launch-day monitoring and a rollback plan.

**Done when:** a real order is placed, shipped and refunded end to end in production.

**Handoff → after launch**
- Next project: the admin portal (screens 07–09 plus Customers, Refill Plans, Discounts, Settings, review moderation, contact inbox), built as new controllers over the existing services.

---

## `docs/HANDOFF.md` template

Copy this block for each finished task:

```md
## Txx · <Task name> — done <date>

**Built**
- …

**Conventions / services introduced (use these, don't reinvent)**
- `ServiceName.method()` — what it's for
- …

**Events added**
- `EventName { payload }` — emitted when …

**Env vars added**
- `VAR_NAME` — purpose

**Endpoints added (api-client regenerated: yes/no)**
- `METHOD /v1/...`

**Decisions made during the task**
- …

**Known gaps / TODO for later tasks**
- …

**Screens the frontend can now wire**
- …
```
