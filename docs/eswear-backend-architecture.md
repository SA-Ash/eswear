# ØSwear Backend Architecture

Backend for the ØSwear storefront and customer portal (eswear.in), built by eShieldz Healthcare Technologies Pvt. Ltd.

| | |
|---|---|
| **Frontend** | Next.js (already built) |
| **Backend** | Node.js · NestJS · TypeScript |
| **Database** | MongoDB (Atlas, Mumbai `ap-south-1`, replica set) via Mongoose |
| **Queue / cache** | Redis + BullMQ |
| **Style** | Modular monolith, two processes (`api`, `worker`) from one codebase |
| **Repo** | pnpm workspaces + Turborepo monorepo |
| **Out of scope (v1)** | Admin portal (screens 07–09). Ops run through Razorpay dashboard, Shiprocket panel and `scripts/` until then. |

---

## 1. System overview

```
 Browser
    │
┌───▼──────────────────────────────────────────────────┐
│ Next.js  (apps/web) — eswear.in                      │
│  Server Components: shop, product, reviews, science, │
│     about, tips  → fetch API server-side (ISR)       │
│  Client Components: cart, checkout, auth, portal,    │
│     Razorpay Checkout, Google Places, geolocation    │
│  Rewrite: /api/*  →  NestJS API (same origin)        │
└───┬──────────────────────────────────────────────────┘
    │ REST /v1 (OpenAPI → typed api-client)
┌───▼──────────────────────────────────────────────────┐
│ NestJS API process (apps/server, main.api.ts)        │──► POST /api/revalidate
│  auth · users · addresses · catalog · inventory ·    │    on Next.js (price,
│  cart · pricing · checkout · orders · payments ·     │    stock, review changes)
│  refill · shipping · reviews · wishlist · content ·  │
│  support · search · overview · uploads ·             │◄── webhooks: Razorpay,
│  notifications                                       │    Shiprocket
└───┬───────────────────────┬──────────────────────────┘
    │                       │ outbox → jobs
┌───▼────────────┐   ┌──────▼────────┐
│ MongoDB Atlas  │◄──┤    Redis      │
│ (replica set,  │   │ BullMQ · OTP  │
│  transactions) │   │ cache · rate  │
└───▲────────────┘   └──────┬────────┘
    │                       │
┌───┴───────────────────────▼──────────────────────────┐
│ Worker process (apps/server, main.worker.ts)         │
│  Cron:  refill lock · refill charge · reservation    │
│         expiry · sale expiry · refill reminders      │
│  Jobs:  notifications · invoices · webhooks ·        │
│         shipments · image processing · stock alerts  │
│         · Next.js revalidation                       │
└──────────────────────────────────────────────────────┘

External: Razorpay (payments, UPI AutoPay / card mandates, refunds)
          MSG91 or Gupshup (OTP SMS + WhatsApp) · SES or Resend (email)
          Shiprocket (serviceability, ETAs, shipments, tracking)
          Google Places / Geocoding (browser-side, referrer-restricted key)
          S3 (review photos, avatars, invoices, lab reports)
```

**Why one codebase, two processes:** the worker reuses the same services as the API (a Refill renewal creates an order through the same `OrdersService` as checkout). Deploy the same Docker image twice with different start commands.

---

## 2. Repository layout

```
eswear/
├── apps/
│   ├── web/                          # Next.js frontend
│   └── server/                       # NestJS API + worker
│       ├── src/
│       │   ├── main.api.ts           # HTTP entry
│       │   ├── main.worker.ts        # BullMQ processors + cron entry
│       │   ├── app.module.ts
│       │   ├── worker.module.ts
│       │   ├── config/               # env validation (zod), typed config
│       │   ├── common/               # guards, interceptors, filters, pipes,
│       │   │                         # pagination, idempotency, money helpers
│       │   ├── infra/
│       │   │   ├── mongo/            # connection, transaction helper, counters
│       │   │   ├── redis/
│       │   │   ├── queue/            # BullMQ setup, queue names
│       │   │   ├── outbox/           # outbox writer + relay
│       │   │   ├── storage/          # S3 presign
│       │   │   └── logger/
│       │   ├── integrations/
│       │   │   ├── razorpay/
│       │   │   ├── sms/              # OTP + WhatsApp provider
│       │   │   ├── email/
│       │   │   ├── shiprocket/
│       │   │   └── nextjs/           # revalidation client
│       │   └── modules/
│       │       ├── auth/
│       │       ├── users/
│       │       ├── addresses/
│       │       ├── catalog/
│       │       ├── inventory/
│       │       ├── cart/
│       │       ├── pricing/
│       │       ├── checkout/
│       │       ├── orders/
│       │       ├── payments/
│       │       ├── refill/
│       │       ├── shipping/
│       │       ├── reviews/
│       │       ├── wishlist/
│       │       ├── content/
│       │       ├── support/
│       │       ├── search/
│       │       ├── overview/
│       │       ├── uploads/
│       │       └── notifications/
│       ├── migrations/               # migrate-mongo: indexes, backfills
│       ├── scripts/                  # seed catalog, approve reviews, adjust stock
│       ├── test/                     # e2e (mongodb-memory-server replica set)
│       ├── Dockerfile
│       └── package.json
├── packages/
│   ├── shared/                       # zod schemas, enums, types, constants (web + server)
│   ├── api-client/                   # generated from OpenAPI (web)
│   ├── tsconfig/
│   └── eslint-config/
├── infra/
│   ├── docker-compose.yml            # mongo (single-node replica set), redis, mailpit
│   └── deploy/
├── docs/
│   ├── adr/
│   └── api/openapi.json
├── .github/workflows/                # lint, test, migrate, deploy
├── .env.example
├── turbo.json
├── pnpm-workspace.yaml
└── package.json
```

### Inside a module

```
modules/orders/
├── orders.module.ts
├── orders.controller.ts        # HTTP only → /v1/me/orders
├── orders.service.ts           # business rules; the only thing other modules call
├── orders.repository.ts        # Mongoose queries for this module's collections only
├── schemas/
│   └── order.schema.ts         # Mongoose schema + indexes
├── dto/                        # request/response types (from packages/shared)
├── events/                     # OrderPaid, OrderShipped, …
├── jobs/                       # worker processors owned by this module
└── orders.service.spec.ts
```

### Module rules

- A module owns its collections. Other modules never query them directly; they call the owning module's exported service or react to its events.
- Controllers contain no business logic, so the future admin portal is just new controllers on top of existing services.
- Every state change that other modules care about writes an outbox event in the same transaction.

---

## 3. Next.js integration

- **Same origin.** `next.config` rewrites `/api/*` to the NestJS server. Auth cookies stay first-party and httpOnly; no CORS.
- **Server Components** forward the incoming session cookie when calling the API for signed-in data (header avatar, cart count, portal).
- **ISR.** Shop, product, reviews, science and tips pages are statically rendered and revalidated. The backend calls the Next.js revalidate endpoint (shared secret) when prices, stock, sales or approved reviews change.
- **Browser-only work.** Razorpay Checkout, Google Places Autocomplete and geolocation run client-side. Payment truth always comes from the backend webhook.
- **Shared contracts.** `packages/shared` zod schemas validate forms in Next.js and requests in NestJS; `packages/api-client` is generated from OpenAPI.

---

## 4. Request pipeline (API)

```
Request
 ├─ Middleware   helmet · request-id · pino logger · rate limiter (Redis)
 ├─ Guards       SessionGuard (required) · OptionalSessionGuard (public pages)
 ├─ Pipes        ZodValidationPipe (schemas from packages/shared)
 ├─ Controller   HTTP mapping only
 ├─ Service      business rules, Mongo transactions
 ├─ Repository   Mongoose queries
 └─ Outbox       events written inside the same transaction
```

**Error shape (all endpoints):**

```json
{ "code": "OTP_INVALID", "message": "Incorrect code, 2 attempts left", "fields": { "otp": "invalid" } }
```

---

## 5. Modules and endpoints

All routes are prefixed with `/v1`. `me/*` routes require a session.

| Module | Screens | Endpoints |
|---|---|---|
| **auth** | A1–A4, L1, 03-L, 04-L | `POST /auth/otp/send` · `POST /auth/otp/verify` · `POST /auth/signup` · `POST /auth/login` · `POST /auth/google` · `POST /auth/password/forgot` · `POST /auth/password/reset` · `POST /auth/refresh` · `POST /auth/logout` |
| **users** | A5, A5b, 06b | `GET /me` · `PATCH /me/profile` · `PATCH /me/fit` · `PATCH /me/notification-prefs` · `POST /me/password` |
| **addresses** | A6, 04b, 06e | `GET /me/addresses` · `POST /me/addresses` · `PATCH /me/addresses/:id` · `DELETE /me/addresses/:id` · `POST /me/addresses/:id/default` |
| **catalog** | 01, 02, 03, 03c | `GET /products?inseam&color&size&pack&sort` · `GET /products/:slug` (variants, stock flags, active sale + `endsAt`, rating summary) |
| **search** | header | `GET /search?q=` (products, FAQs, tips) |
| **cart** | 04 | `GET /cart` (with quote) · `POST /cart/items` · `PATCH /cart/items/:id` · `DELETE /cart/items/:id` · `POST /cart/items/:id/move-to-wishlist` · `POST /cart/coupon` · `DELETE /cart/coupon` |
| **pricing** | every price | Internal only. Returns a `Quote` (lines + totals + GST breakdown). |
| **checkout** | 04b–04b-4, 04c | `GET /checkout/delivery-options?pin=` · `POST /checkout` (requires `Idempotency-Key`) · `GET /checkout/:orderId/status` |
| **payments** | 04b, 06f | `POST /webhooks/razorpay` · `GET /me/payment-methods` · `DELETE /me/payment-methods/:id` · `GET /me/store-credit` |
| **orders** | 04c, 06, 06c | `GET /me/orders?type=all\|refill\|one_time\|returns` · `GET /me/orders/:id` · `GET /me/orders/:id/invoice` · `POST /me/orders/:id/reorder` · `POST /me/orders/:id/returns` |
| **refill** | 06, 06h–06k, 06r | `GET /me/refill` · `PATCH /me/refill/frequency` · `PUT /me/refill/next-box` · `POST /me/refill/ship-now` · `POST /me/refill/boxes/:id/skip` · `POST /me/refill/boxes/:id/delay` · `POST /me/refill/boxes/:id/undo` · `POST /me/refill/pause` · `POST /me/refill/resume` · `POST /me/refill/cancel` · `PATCH /me/refill/address` · `PATCH /me/refill/payment` |
| **shipping** | 04b, 06c | `GET /shipping/serviceability?pin=` · `POST /webhooks/shiprocket` |
| **reviews** | 01c, 01d, 05r | `GET /reviews/top?productId` · `GET /reviews/summary?productId` · `GET /reviews?productId&rating&size&inseam&photos&sort&page` · `POST /reviews` · `POST /reviews/:id/helpful` · `POST /reviews/:id/report` |
| **wishlist** | 03b | `GET /me/wishlist` · `POST /me/wishlist` · `DELETE /me/wishlist/:id` · `POST /me/wishlist/add-all-to-cart` · `POST /me/wishlist/:id/notify` · `POST /me/wishlist/share` · `GET /wishlists/shared/:token` |
| **content** | 05, 06d | `GET /tips?category=` · `GET /tips/:slug` · `POST /me/tips/:id/save` · `DELETE /me/tips/:id/save` · `GET /faqs?page=` · `GET /lab-results` · `GET /lab-reports/:id` |
| **support** | 05c, 05d, footer | `POST /contact` · `POST /newsletter` |
| **overview** | 06 | `GET /me/overview` (Refill card, drawer stats, old-pairs warning, recent orders, tips) |
| **uploads** | 01d, 06b | `POST /uploads/presign` (review photos, avatar → direct S3 upload) |
| **notifications** | — | Internal: templates, channel routing (email / SMS / WhatsApp), respects user preferences |

---

## 6. Data model (MongoDB)

### Principles

- **Money is integer paise** (`Number`, never floats or `Decimal128`). The API returns paise plus a formatted ₹ string.
- **Embed** what is always read with its parent and is bounded (addresses in user, items in cart/order, timeline in order). **Reference** what grows without bound or is queried on its own (reviews, refill boxes, inventory).
- **Snapshot** prices, product names and the shipping address onto orders at purchase time.
- **Transactions** (replica set required) for checkout, payment confirmation, refill charging and stock changes. Keep them short; `writeConcern: majority`.
- **Indexes** are created by `migrate-mongo` migrations; `autoIndex: false` in production.
- **Denormalised read models** (product rating summary, user store-credit balance, plan savings) are updated by the worker from events.

### Collections

#### Identity

```ts
users {
  _id, email?, emailVerifiedAt?, phone?, phoneVerifiedAt?,      // phone in E.164 (+91…)
  passwordHash?, googleId?,
  firstName, lastName, dob?, avatarUrl?,
  fit: { size?: 'S'|'M'|'L'|'XL'|'XXL', inseam?: 3|5|7, phoneCarry?: 'left'|'right_front'|'back' },
  notificationPrefs: { refillReminders: bool, backInStock: bool, journal: bool },
  addresses: [{ _id, label: 'home'|'work'|'other', name, phone, line1 /* flat */, line2 /* area */,
                city, state, pin, location?: { lat, lng }, placeId?, isDefault }],
  savedTipIds: ObjectId[],
  storeCreditPaise,                                             // cached; ledger is source of truth
  marketingConsentAt?, createdAt, updatedAt
}
// indexes: email (unique, sparse) · phone (unique, sparse) · googleId (unique, sparse)

refresh_tokens { _id, userId, tokenHash, family, userAgent, ip, expiresAt, revokedAt? }
// indexes: tokenHash (unique) · userId · expiresAt (TTL)

store_credit_entries { _id, userId, deltaPaise, reason: 'refund'|'goodwill'|'redeemed', orderId?, createdAt }
// indexes: { userId, createdAt: -1 }
```

OTP codes live in **Redis**, not Mongo: `otp:{purpose}:{target}` → `{ hash, attempts }`, TTL 10 min.

#### Catalog and inventory

```ts
products {
  _id, slug, name,                                // 'shield-boxer-brief'
  kind: 'brief'|'accessory', inseam?: 3|5|7,
  description, accordions: [{ title, body }],
  images: [{ key, alt, color?, order }],
  mrpPaise,                                       // 149900
  colors: [{ name, hex }],
  variants: [{ sku, color, inseam, size, active }], // 'SBB-5-BLK-M'
  rating: { avg, count, histogram: { 1,2,3,4,5 }, trueToSizePct },  // denormalised
  active, createdAt, updatedAt
}
// indexes: slug (unique) · variants.sku (unique) · { active, kind }

sale_events { _id, name, percentOff, productIds?: ObjectId[] /* empty = all */, startsAt, endsAt, active }
// indexes: { active, startsAt, endsAt }

inventory { _id, sku, productId, onHand, reserved, available, committedRefill, lowStockThreshold, updatedAt }
// indexes: sku (unique) · { productId }

stock_reservations { _id, orderId, items: [{ sku, qty }], status: 'active'|'committed'|'released', expiresAt, createdAt }
// indexes: orderId (unique) · { status, expiresAt }   ← released by cron, NOT a TTL index

stock_movements { _id, sku, delta, reason: 'sale'|'release'|'restock'|'return'|'adjust', refId?, at }
// indexes: { sku, at: -1 }
```

**Stock operations (atomic, no race conditions):**

| Action | Update |
|---|---|
| Reserve | `updateOne({ sku, available: { $gte: qty } }, { $inc: { available: -qty, reserved: qty } })` (fails if not enough) |
| Commit (payment captured) | `$inc: { reserved: -qty, onHand: -qty }` |
| Release (expired / failed) | `$inc: { reserved: -qty, available: qty }` |
| Restock / return | `$inc: { onHand: qty, available: qty }` → emits `VariantRestocked` when `available` goes from 0 to >0 |

#### Cart and pricing

```ts
carts {
  _id, userId,
  items: [{ _id, productId, purchaseType: 'single'|'pack3'|'refill',
            refillFrequencyMonths?: 2|3|4|6, qty,
            picks: [{ sku }],                      // 1 pick, or 3 for a mixed-colour 3-pack
            addedAt }],
  couponCode?, updatedAt
}
// indexes: userId (unique)
// The quote is computed on every read, never stored on the cart.

coupons {
  _id, code, type: 'percent'|'flat', value, minOrderPaise?, maxDiscountPaise?,
  firstOrderOnly, perUserLimit, usageLimit?, usedCount, excludesRefill, startsAt, endsAt, active
}
// indexes: code (unique)

coupon_redemptions { _id, couponId, userId, orderId, createdAt }
// indexes: { couponId, orderId } (unique) · { couponId, userId }
```

#### Orders, payments, returns

```ts
orders {
  _id, number,                                    // 'ES-21950'
  userId, type: 'one_time'|'refill', refillPlanId?, refillBoxId?,
  status: 'pending_payment'|'paid'|'processing'|'shipped'|'out_for_delivery'
        |'delivered'|'cancelled'|'expired'|'returned'|'partially_returned',
  items: [{ productId, name, purchaseType, qty, picks: [{ sku, color, inseam, size }],
            mrpPaise, saleDiscountPaise, planDiscountPaise, couponDiscountPaise, linePaise,
            gst: { hsn, ratePct, taxablePaise, taxPaise } }],
  totals: { mrpPaise, saleDiscountPaise, planDiscountPaise, couponDiscountPaise,
            deliveryPaise, codFeePaise, storeCreditPaise, totalPaise },
  coupon?: { code, discountPaise },
  delivery: { method: 'standard'|'express', etaFrom, etaTo },
  shippingAddress: { name, phone, line1, line2, city, state, pin },   // snapshot
  contact: { email?, phone },
  payment: { method: 'upi'|'card'|'netbanking'|'wallet'|'emi'|'cod', status,
             razorpayOrderId?, razorpayPaymentId?, display },          // 'UPI · x@okhdfc'
  shipment?: { awb, courier, trackingUrl, status },
  invoice?: { number, key },
  timeline: [{ status, at, note? }],
  idempotencyKey, placedAt?, createdAt, updatedAt
}
// indexes: number (unique) · { userId, createdAt: -1 } · { status, createdAt }
//          payment.razorpayOrderId (unique, sparse) · shipment.awb (sparse) · { userId, idempotencyKey } (unique)

counters { _id: 'order', seq }                    // findOneAndUpdate $inc → ES-{seq}

payments {
  _id, orderId?, refillBoxId?, userId, provider: 'razorpay',
  razorpayOrderId, razorpayPaymentId?, amountPaise, method, status: 'created'|'authorized'|'captured'|'failed'|'refunded',
  refunds: [{ razorpayRefundId, amountPaise, status, at }],
  errorCode?, createdAt, updatedAt
}
// indexes: razorpayOrderId (unique) · razorpayPaymentId (unique, sparse) · { orderId }

payment_methods { _id, userId, razorpayCustomerId, tokenId, brand, last4, expMonth, expYear, isDefault }
// Card data never touches our servers. indexes: { userId }

mandates {
  _id, userId, refillPlanId, type: 'upi_autopay'|'card_emandate',
  razorpaySubscriptionId?, razorpayTokenId?, maxAmountPaise, display, status: 'pending'|'active'|'paused'|'cancelled'|'failed'
}
// indexes: { userId } · refillPlanId

returns {
  _id, orderId, userId, items: [{ sku, qty }], reason, comment?,
  status: 'requested'|'pickup_scheduled'|'received'|'refunded'|'rejected',
  refund?: { to: 'original'|'store_credit', amountPaise }, createdAt, updatedAt
}
// indexes: { userId, createdAt: -1 } · { orderId }
```

#### Refill Plan

```ts
refill_plans {
  _id, userId, status: 'active'|'paused'|'payment_failed'|'cancelled',
  frequencyMonths: 2|3|4|6,
  items: [{ sku, color, inseam, size }],          // one entry per pair
  addressId, mandateId,
  memberSince, pausedUntil?, cancelledAt?, cancelReason?,
  stats: { boxesDelivered, savedPaise },          // denormalised ("Saved on your plan")
  createdAt, updatedAt
}
// indexes: { userId, status } · partial unique on userId where status != 'cancelled'

refill_boxes {
  _id, planId, userId,
  scheduledFor, locksAt,                          // locksAt = scheduledFor − 3 days
  status: 'scheduled'|'locked'|'charging'|'charged'|'shipped'|'delivered'|'skipped'|'failed',
  items?: [{ sku, color, inseam, size }],         // snapshot at lock time
  skipReason?: 'enough_pairs'|'travelling'|'too_expensive'|'other',
  delayedFrom?, chargeAttempts, lastChargeError?, orderId?, createdAt, updatedAt
}
// indexes: { status, locksAt } · { status, scheduledFor } · { planId, scheduledFor }
```

#### Reviews, wishlist, content, support

```ts
reviews {
  _id, productId, userId, orderId?,
  status: 'pending'|'approved'|'rejected', verified,
  rating /* 1–5 */, fit: 'small'|'true'|'large', title, body,
  bought: { size, inseam, color },
  photos: [{ key, width, height }],               // max 3
  author: { displayName /* 'Marcus K.' */, city },
  helpfulCount, reportCount, approvedAt?, createdAt
}
// indexes: { productId, status, createdAt: -1 } · { productId, status, rating }
//          { userId, productId } (unique)

review_votes   { _id, reviewId, userId, createdAt }          // unique { reviewId, userId }
review_reports { _id, reviewId, userId, reason, createdAt }  // unique { reviewId, userId }

wishlist_items  { _id, userId, productId, sku, notifyOnRestock, addedAt }
// indexes: { userId, sku } (unique) · { sku, notifyOnRestock }
wishlist_shares { _id, userId, token, createdAt }            // token (unique)

tips         { _id, slug, title, summary, body, category: 'at_work'|'at_night'|'on_the_move', readMinutes, featured, order, published }
faqs         { _id, page: 'science'|'general', question, answer, order }
lab_results  { _id, band, frequencyLabel, attenuationDb, blockedPct, condition: 'new'|'after_100_washes', order }
lab_reports  { _id, title, standard /* 'ASTM D4935' */, lab, fileKey, publishedAt }

contact_messages       { _id, userId?, firstName, lastName, email, phone?, message, status: 'new'|'replied', createdAt }
newsletter_subscribers { _id, email, source, consentAt, unsubscribedAt? }   // email (unique)
```

#### Platform

```ts
outbox_events     { _id, type, payload, status: 'pending'|'processing'|'done'|'failed', attempts, availableAt, createdAt }
// indexes: { status, availableAt }

webhook_events    { _id, provider: 'razorpay'|'shiprocket', eventId, type, payload, receivedAt, processedAt? }
// indexes: { provider, eventId } (unique) · receivedAt (TTL 180 days)

idempotency_keys  { _id, userId, key, route, status, response?, expiresAt }
// indexes: { userId, key } (unique) · expiresAt (TTL 24 h)

notification_log  { _id, userId?, channel: 'email'|'sms'|'whatsapp', template, to, status, providerRef?, createdAt }
// indexes: { userId, createdAt: -1 } · createdAt (TTL 180 days)
```

---

## 7. Key flows

### 7.1 Pricing engine

One function (`PricingService.quote`) produces every price shown on the site: product page, cart, checkout, wishlist, Refill box.

```
MRP
 → active sale %                (sale_events)
 → plan discount                (Refill 15% / 3-pack rule)
 → coupon                       (coupons; first-order, min order, refill exclusions)
 → delivery fee                 (Standard free, Express ₹99)
 → COD fee                      (₹49; not allowed on Refill)
 → store credit
 = total (GST inclusive, broken out per line for the invoice)
```

Rounding is per line in paise. GST rate is per line by HSN code and per-piece price; confirm the slabs with your CA.

### 7.2 Sign-up, login, sessions

1. `POST /auth/otp/send` stores a hashed 6-digit code in Redis (10 min TTL). Rate limits: 3 sends per target per 10 min, 10 per IP per hour. Phone sends via SMS with WhatsApp fallback.
2. `POST /auth/otp/verify` (max 3 attempts) returns a short-lived `signupToken` (or `resetToken` for forgot password).
3. `POST /auth/signup` with `signupToken` + password creates the user and sets the session.
4. `POST /auth/google` verifies the Google ID token, skips OTP and password, and returns the profile name for A5.
5. `POST /auth/login` takes email or +91 phone plus password.

**Sessions:** 15-minute access JWT and a rotating refresh token, both in httpOnly `SameSite=Lax` cookies. "Keep me logged in" makes the refresh token last 30 days; otherwise it's a browser-session cookie. Reused refresh tokens revoke the whole token family.

The "add to cart after login" resume is handled by the frontend; the backend only returns a session.

### 7.3 Checkout

```
POST /checkout  (Idempotency-Key)
 ├─ re-quote cart, validate address + PIN serviceability
 ├─ TRANSACTION
 │   ├─ create order (pending_payment, number from counters)
 │   ├─ reserve stock (conditional $inc) → stock_reservations (expires in 15 min)
 │   └─ outbox: OrderCreated
 ├─ create Razorpay order (or subscription/mandate if cart has Refill)
 └─ return { orderId, razorpay: {...} } → Razorpay Checkout in the browser

POST /webhooks/razorpay  (payment.captured)
 ├─ verify signature, dedupe on eventId (webhook_events)
 ├─ enqueue → worker
 └─ worker TRANSACTION
     ├─ order → paid, timeline entry
     ├─ reservation → committed (onHand −qty)
     ├─ coupon redemption, store credit debit
     ├─ create refill_plan + first refill_boxes (if Refill)
     └─ outbox: OrderPaid
           → confirmation email/SMS/WhatsApp
           → invoice PDF → S3
           → Shiprocket shipment
           → product page revalidation (stock)
```

- **COD:** skips Razorpay; order confirmed directly with the ₹49 fee.
- **Abandoned payment:** reservation expires (cron), stock released, order → `expired`.
- `GET /checkout/:orderId/status` lets the frontend poll while the webhook lands, then show 04c.

### 7.4 Refill box lifecycle

```
scheduled ──(T−3d cron)──► locked ──(T cron)──► charging ──► charged ──► order created ──► shipped ──► delivered
    │                         │                     │
    ├─ skip ──► skipped       │                     └─ fail → retry ×3 over 72 h
    ├─ delay (≤ 8 weeks)      │                            → notify customer
    ├─ undo skip              │                            → plan: payment_failed
    └─ pause / cancel         └─ ship-now: charge immediately, reset cycle from today
                                 (disabled while a box is in transit)
```

- Edit box (`PUT /me/refill/next-box`) is allowed until `locksAt`; it updates the plan's items for this and future boxes.
- Changing frequency recalculates `scheduledFor` and `locksAt` for all `scheduled` boxes.
- The worker always keeps the next 3 boxes generated (for the "Upcoming boxes" list).
- `inventory.committedRefill` is recomputed from locked and scheduled boxes in the next wave.
- Reminder sent 5 days before `scheduledFor` (if `refillReminders` is on).

### 7.5 Reviews

1. `POST /uploads/presign`, then the browser uploads photos straight to S3 (max 3).
2. `POST /reviews` creates a `pending` review. `verified = true` if the user has a delivered order containing that product.
3. Approval runs through `scripts/approve-reviews` until the admin portal exists.
4. On approval, an outbox event makes the worker recompute `products.rating`, refresh the Redis cache for top and summary, and revalidate the Next.js pages.

**Top 6 (home carousel):** approved, has text, sorted by rating then recency, cached in Redis.

### 7.6 Back in stock

A restock or return that takes `available` from 0 to above 0 emits `VariantRestocked`. The worker emails every `wishlist_items` entry with `notifyOnRestock = true` for that SKU (if `backInStock` is enabled), then clears the flag.

---

## 8. Worker: schedules and queues

| Type | Name | Runs |
|---|---|---|
| Cron | `refill.lock` | Daily 02:00 IST |
| Cron | `refill.charge` | Daily 06:00 IST |
| Cron | `refill.reminder` | Daily 09:00 IST (5 days before ship) |
| Cron | `refill.generate` | Daily (keep next 3 boxes per plan) |
| Cron | `reservations.expire` | Every minute |
| Cron | `sales.expire` | Every minute (+ revalidate) |
| Relay | `outbox.relay` | Polls `outbox_events` every second (claim with `findOneAndUpdate`) |
| Queue | `notifications` | Email · SMS · WhatsApp |
| Queue | `invoices` | PDF → S3 |
| Queue | `webhooks.razorpay` · `webhooks.shiprocket` | — |
| Queue | `shipments.create` | — |
| Queue | `images.process` | Resize review photos and avatars |
| Queue | `stock-alerts` | — |
| Queue | `ratings.recompute` | — |
| Queue | `next.revalidate` | — |

All jobs are retried with exponential backoff and must be idempotent. Failed jobs go to a dead-letter list and alert.

---

## 9. Cross-cutting concerns

- **Validation:** zod schemas in `packages/shared`, used by Next.js forms and NestJS pipes.
- **Idempotency:** required on `POST /checkout`, `ship-now` and returns; stored in `idempotency_keys` (24 h).
- **Rate limiting:** Redis-backed; strict on OTP, login, contact and review submission.
- **Caching:** Redis for catalog, sale state, review summary and top reviews; Next.js ISR for pages.
- **Search:** Atlas Search index on products, FAQs and tips (fallback: Mongo `$text` index locally).
- **Security:** helmet; httpOnly cookies; origin check on mutating requests (CSRF); Razorpay and Shiprocket webhook signature verification; no card data stored; secrets from env/secret manager; PII access logged.
- **Data protection (DPDP Act 2023):** consent flags for marketing; account export and deletion endpoints planned.
- **Observability:** pino JSON logs with request IDs; Sentry; `/health` and `/ready`; BullMQ failure alerts; Atlas monitoring.
- **Testing:** unit tests per service; e2e with `mongodb-memory-server` in replica-set mode (needed for transactions); Razorpay and Shiprocket mocked.

---

## 10. Environments and deployment

| | Local | Production |
|---|---|---|
| MongoDB | Docker, single-node replica set (`rs0`) | MongoDB Atlas, Mumbai, M10+ |
| Redis | Docker | Managed Redis (Upstash / ElastiCache) |
| Email | Mailpit | SES or Resend |
| Storage | MinIO or local S3 mock | AWS S3 (ap-south-1) |
| Web | `pnpm dev` | Vercel or container |
| Server | `pnpm dev` (api + worker) | One Docker image, two services: `api`, `worker` |

**CI (`.github/workflows`):** lint → typecheck → unit tests → e2e → build → run migrations (`migrate-mongo up`) → deploy api + worker.

---

## 11. Open decisions

1. **Pricing rules.** Screens disagree: 3-pack "save 10%" vs 40% sale + 15% Refill; Refill box shown as ₹2,292 and ₹3,822. Needs one agreed rule set before building `pricing`.
2. **Providers:** SMS/WhatsApp OTP (MSG91 vs Gupshup), email (SES vs Resend), shipping (Shiprocket assumed).
3. **Refill recurring payments:** Razorpay Subscriptions vs tokenised recurring charges; UPI AutoPay limits per charge.
4. **Reviews:** one review per user per product (assumed) or per order.
5. **Returns flow:** 60-night trial rules (worn returns, exchange vs refund, store credit option).
6. **Product claims:** home page says silver-plated polyamide, Science page says stainless steel core; lab figures are placeholders. Backend serves these from `lab_results` and `lab_reports`, so they should match the real test report.

## 12. Later (not in v1)

- Admin portal: orders, inventory and purchase orders, analytics, customers, Refill Plans, discounts, review moderation, contact inbox. Added as new controllers over existing services.
- Analytics read models (Mongo aggregation pipelines or export to a warehouse).
