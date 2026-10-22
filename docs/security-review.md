# Security review (T20) — 2026-10-22

Status key: ✅ fine as is · 🔧 fixed in T20 · ⚠️ open (owner/action noted).

## Auth cookies & sessions

- ✅ `es_at` (15 min JWT, HS256, issuer-checked, `typ: access`) and `es_rt` (opaque, hashed in DB, rotated with family revocation on reuse):
  - `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when `NODE_ENV=production`, optional `COOKIE_DOMAIN`;
  - refresh is a session cookie unless "keep me logged in".
- ✅ Production refuses to boot without `JWT_ACCESS_SECRET` / `JWT_SIGNUP_SECRET` (≥ 32 chars, must differ).
- ✅ Logs redact `cookie`, `authorization`, `set-cookie`, `x-api-key`, `x-razorpay-signature` and known secret keys.

## CSRF, origin, CORS, headers

- ✅ `OriginCheckMiddleware`:
  - a mutating request whose `Origin` isn't in `WEB_ORIGINS` gets 403 `ORIGIN_NOT_ALLOWED`;
  - requests without `Origin` (webhooks, server-to-server) pass and rely on signatures;
  - combined with `SameSite=Lax` this covers CSRF.
- ✅ No CORS. The browser calls the API same-origin through the Next.js rewrite (`/api/* → API`), so cross-origin reads stay blocked by default.
- ✅ Helmet defaults on the API: CSP `default-src 'self'`, HSTS 1 year, `nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, COOP/CORP. `x-powered-by` is off.
- 🔧 **Web app headers:** `apps/web/next.config.ts` `headers()` now sends, on every path:
  - `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`;
  - `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`;
  - HSTS in production;
  - and the `X-Powered-By` header is off.
  - ⚠️ Still open: a `script-src` CSP. It needs per-request nonces through a proxy, and must allow Razorpay Checkout (`checkout.razorpay.com`) and Google Maps/Identity. Do it once those integrations are final.
- ⚠️ **`trust proxy`:** `trust proxy` is 1, so `req.ip` comes from the last `X-Forwarded-For` hop.
  - Risk: if the API is reachable directly (not only through the load balancer / Next.js), a client can spoof `X-Forwarded-For` and dodge IP rate limits.
  - At deploy: keep the API private behind the LB, and set `trust proxy` to the real hop count (LB → Next → API is 2).
  - **Owner:** T21 deploy.

## Rate limits

`@RateLimit` is a global guard (Redis sliding window). Every route that sends messages, checks credentials, takes money or writes now has a limit.

- 🔧 **Bug fixed: `key: "user"` limits were counting by IP.**
  - Cause: global guards run before the route's `SessionGuard`, so `req.user` was never set when the limiter ran. Every per-user limit (checkout, presign, reviews, returns, coupon, change-password) silently became a per-IP limit. That's too strict behind a shared NAT and does nothing against one user on many IPs.
  - Fix: the guard now verifies the `es_at` cookie itself for `key: "user"` rules (an invalid token counts by IP).
  - Test: `test/rate-limit-user.e2e-spec.ts`, which also fails without the fix.
- ✅ Already limited:
  - auth: OTP send/verify, signup, login, Google, password forgot/reset, refresh;
  - checkout, coupon, presign, returns, review submit;
  - pricing quote, serviceability, delivery options, shared wishlist;
  - contact, newsletter, search, change password.
- 🔧 Added:

  | Area            | Routes                                                                     | Limit                           |
  | --------------- | -------------------------------------------------------------------------- | ------------------------------- |
  | Reviews         | helpful / report / delete                                                  | 120 / 20 / 30 per user per hour |
  | Refill          | edits (next box, frequency, skip/delay/undo, pause/resume/cancel, address) | 60 per user per hour            |
  | Refill          | ship-now                                                                   | 5 per user per hour             |
  | Refill          | payment-method update                                                      | 10 per user per hour            |
  | Cart            | writes                                                                     | 120 per user (or IP) per minute |
  | Wishlist        | writes                                                                     | 60 per minute                   |
  | Wishlist        | share                                                                      | 10 per hour                     |
  | Addresses       | create / update / delete / default                                         | 30 per hour                     |
  | Tips            | save / unsave                                                              | 120 per minute                  |
  | Newsletter      | confirm / unsubscribe                                                      | 30 per IP per hour              |
  | Lab reports     | report link                                                                | 60 per IP per hour              |
  | Checkout        | status poll                                                                | 240 per 10 min                  |
  | Payment methods | delete                                                                     | 20 per hour                     |
  | Dev simulators  | all                                                                        | 60 per 10 min                   |

- 🔧 **`me.controller.ts`:**
  - `PATCH /me/profile` (which also sets the avatar): 20 per user per hour;
  - `PATCH /me/fit` and `PATCH /me/notification-prefs`: 60 per hour;
  - `GET /me/export`: 5 per hour;
  - `DELETE /me`: 5 per 15 minutes.

## Webhooks

- ✅ Razorpay:
  - HMAC-SHA256 over the exact raw bytes (`rawBody: true`), compared with `timingSafeEqual` after a length check;
  - stored once per `provider + eventId` (BullMQ `jobId`), then processed by the worker.
- ✅ Shiprocket: the `x-api-key` token is compared in constant time; the dedupe key is `awb + status + timestamp`.
- ✅ Replay: a replayed body with a new `x-razorpay-event-id` passes the signature check, but every handler is idempotent (payment capture, refund and status transitions are guarded by state), so nothing happens twice.
- 🔧 **Critical: production could run with mock payments.**
  - Found: `PAYMENTS_PROVIDER` defaults to `mock` and `PAYMENTS_ALLOW_MOCK` was declared but never enforced. A production build without `PAYMENTS_PROVIDER=razorpay` would therefore:
    - accept webhooks signed with the public mock secret;
    - expose the payment simulator.
  - Fixed in this review: the dev payment/shipment simulators now refuse requests when `NODE_ENV=production`, unless `PAYMENTS_ALLOW_MOCK` / `SHIPPING_ALLOW_MOCK` is set for staging.
  - 🔧 Fixed: `config/env.schema.ts` now refuses to start in production unless `PAYMENTS_PROVIDER=razorpay` (or `PAYMENTS_ALLOW_MOCK` is set for staging), as for shipping.

## Input size limits

- ✅ JSON and urlencoded bodies are capped at 100 kB. Webhooks are parsed under the same limit.
- ✅ Zod caps lengths on every free-text input (names, address lines, review title/body, contact message, comments) and on arrays: picks ≤ 3, Refill pairs ≤ 6, review photos ≤ 3, qty ≤ 20.
- 🔧 Added caps:
  - token fields (`signupToken`, `resetToken` ≤ 4 kB; Google `idToken` ≤ 8 kB);
  - id fields (`addressId`, quote line `id`, return `lineId` / `sku`);
  - return requests (≤ 50 items, qty ≤ 100);
  - `page` ≤ 1000 on every paginated list (stops huge `skip` scans).

## Uploads (presign)

- ✅ Per kind (avatar 5 MB, review photo 10 MB), only JPEG, PNG or WebP are allowed.
- ✅ Content-Type and Content-Length are signed, so S3 rejects any other file. The local driver checks both and the exact byte count.
- ✅ Key prefix per user and kind (`uploadPrefix(kind, userId)`). `checkUploaded` checks the prefix, rejects `..` and re-checks the size before a key is used. URLs expire. 30 presigns per user per hour.
- ✅ Review photos are re-encoded by sharp (EXIF stripped) before they're shown.

## Dev-only routes

- 🔧 `POST /v1/dev/payments/*` and `/v1/dev/shipments/*` are refused when `NODE_ENV=production`, unless the staging `*_ALLOW_MOCK` flag is set; they also need the mock provider.
- ✅ The local storage routes (`/v1/uploads/local/*`) only work with `STORAGE_DRIVER=local`, which production refuses.
- ✅ Swagger UI is off in production by default.

## Dependencies (`pnpm audit --prod`)

Before: 59 advisories (1 critical, 23 high). After: **1 moderate**.

- 🔧 Fixed:
  - `fast-xml-parser` (critical/high, via `@aws-sdk/client-s3`): pnpm override `^5.5.6` in `pnpm-workspace.yaml`.
  - `axios` 1.13.2 → 1.20.0 (web).
  - `sharp` 0.34.4 → 0.35.5 (libvips/libheif/librsvg CVEs).
  - `nodemailer` 7 → 10.0.16 (SMTP provider; the notifications e2e tests pass).
- ⚠️ `js-yaml` (moderate, via `@nestjs/swagger`): wait for the swagger release; it's only used to render the docs.

## Secrets

- ✅ No keys, tokens or private keys in tracked files. Searched for: Razorpay live/test keys, AWS `AKIA…`, `BEGIN … PRIVATE KEY`, Google `AIza…`, GitHub `ghp_`, Slack `xox…`. The only hit is a fake `rzp_live_x` in a unit test.
- ✅ `.gitignore` covers `.env`, `.env.*` (except `.env.example`), `*.pem`, `.data/` (local storage) and `/backups/`. `.env.example` has empty values for every secret.
- ⚠️ At deploy: put secrets in the host's secret manager, not in a `.env` on disk. Rotate the dev `JWT_*` secrets if they were ever shared.

## Checklist summary

| Area                                | Status                                      |
| ----------------------------------- | ------------------------------------------- |
| Auth cookies                        | ✅                                          |
| CSRF / origin check                 | ✅                                          |
| API security headers                | ✅                                          |
| Web security headers                | 🔧 (script-src CSP ⚠️)                      |
| Rate limits                         | 🔧 (user-key bug, gaps, `me.controller.ts`) |
| Webhook signatures + idempotency    | ✅                                          |
| Mock payments in production         | 🔧 (simulator and env check)                |
| Input size limits                   | 🔧                                          |
| Presign restrictions                | ✅                                          |
| Dev-only routes                     | 🔧                                          |
| Dependency audit                    | 🔧 (1 moderate left)                        |
| Secrets                             | ✅                                          |
| `trust proxy` / direct API exposure | ⚠️ deploy                                   |
