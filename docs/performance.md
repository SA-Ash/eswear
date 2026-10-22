# Performance (T20) — 2026-10-22

Measured on the **dev box**: one laptop running API + worker in watch mode, the Next.js dev server, and Mongo, Redis and Mailpit in Docker, with the seeded catalog (4 products, 61 SKUs). Load generator and API share the same CPU. The numbers show the code paths are healthy; they aren't a production capacity figure. Re-run on staging (k6) before launch.

## Targets

| Path                                                   | Target       | Result (dev)                                                            |
| ------------------------------------------------------ | ------------ | ----------------------------------------------------------------------- |
| Product page API (`GET /v1/products/:slug`)            | p95 < 200 ms | **p95 5.1 ms**, p99 6.4 ms, ~2,800 req/s (20 VUs) ✓                     |
| Product list (`GET /v1/products`)                      | p95 < 200 ms | **p95 5.2 ms**, p99 6.6 ms, ~2,800 req/s ✓                              |
| Checkout (`POST /v1/checkout`, prepaid, mock Razorpay) | p95 < 800 ms | **p95 146 ms**, p50 33 ms, max 517 ms (8 concurrent users × 3 orders) ✓ |

Checkout flow details from the same run: add to cart p95 56 ms, dev capture p95 11 ms, status poll p95 8 ms. Orders reached `paid` in ~0.9 s for all 24 orders with 0 failures. The slowest checkout is the first one per user (cold Mongo transaction plus Razorpay mock order).

**Catalog Redis cache hit rate:** 99.998% (168,537 hits / 4 misses during the run). It's served by version-keyed entries with a 5-minute TTL; misses happen only after an invalidation (stock state or sale change).

## How to run

```bash
# Node fallback (no install): needs the dev stack running
node load/node/products.mjs --vus 20 --seconds 30
node load/node/checkout.mjs --users 8 --orders 3     # signs users up via Mailpit OTPs; creates real orders in the DB

# k6 (staging / CI)
API_URL=https://staging-api.eswear.in k6 run load/k6/products.js
API_URL=… MAILPIT_URL=… USERS=20 k6 run load/k6/checkout.js   # staging with PAYMENTS_PROVIDER=mock

# Cache hit rate since the last reset
pnpm --filter @eswear/server cache:stats [-- --reset]
```

Each virtual user sends its own `X-Forwarded-For`, so per-IP limits behave like real traffic. Per-user limits still apply (10 checkouts per 10 min per user), so checkout load needs many users, not many orders per user. The scripts exit 1 when a threshold fails.

## Index review (`pnpm --filter @eswear/server db:explain`)

The script runs `explain("executionStats")` on the hot queries and flags `COLLSCAN`, in-memory `SORT`, and queries that examine more than 10× the documents they return. `-- --strict` exits 1 for CI.

First run found 4 problems, fixed by migration `20261026000002-perf-indexes`:

- **order by `payment.razorpayOrderId`** (every webhook / status poll): `COLLSCAN`. The T12 unique index is partial (`$type: "string"`), which the planner can't use for a plain equality. Fix: added the sparse lookup index `payment_razorpayOrderId_lookup`.
- **order history** (`userId` + statuses, sorted by `placedAt`): in-memory sort. Fix: added `userId_placedAt_createdAt`.
- **wishlist by user** (sorted by `addedAt`): in-memory sort. Fix: added `userId_addedAt`.
- **top reviews** (`status: approved`, sorted by rating then date): in-memory sort. Fix: added `status_rating_createdAt`.
- **Accepted:** the catalog list sorts a handful of products in memory, behind the Redis cache.

After the migration:

    ✓ product by slug                slug_unique                          keys 1 docs 1 → 1 (0 ms, 4 in products)
    ~ catalog list (popular)         active_kind                          keys 4 docs 4 → 4 (0 ms, 4 in products)  in-memory SORT (accepted: a handful of products, served from the Redis cache)
    ~ catalog list (by inseam)       active_kind                          keys 4 docs 4 → 1 (0 ms, 4 in products)  in-memory SORT (accepted: a handful of products, served from the Redis cache)
    ✓ variants by sku                variants_sku_unique                  keys 4 docs 1 → 1 (0 ms, 4 in products)
    ✓ inventory by sku $in           sku_unique                           keys 6 docs 3 → 3 (0 ms, 61 in inventory)
    ✓ cart by user                   userId_unique                        keys 0 docs 0 → 0 (0 ms, 2 in carts)
    ✓ wishlist by user               userId_addedAt                       keys 0 docs 0 → 0 (0 ms, 1 in wishlist_items)
    ✓ restock watchers               sku_notifyOnRestock                  keys 0 docs 0 → 0 (0 ms, 1 in wishlist_items)
    ✓ orders by user (history)       userId_placedAt_createdAt            keys 0 docs 0 → 0 (0 ms, 1 in orders)
    ✓ order by razorpayOrderId       payment_razorpayOrderId_lookup       keys 0 docs 0 → 0 (0 ms, 1 in orders)
    ✓ order by AWB                   shipment_awb                         keys 0 docs 0 → 0 (0 ms, 1 in orders)
    ✓ payment by razorpayOrderId     razorpayOrderId_unique               keys 0 docs 0 → 0 (0 ms, 1 in payments)
    ✓ refill boxes due to lock       status_locksAt                       keys 0 docs 0 → 0 (0 ms, 0 in refill_boxes)
    ✓ refill boxes due to charge     status_scheduledFor                  keys 0 docs 0 → 0 (0 ms, 0 in refill_boxes)
    ✓ refill next box of plan        planId_scheduledFor                  keys 0 docs 0 → 0 (0 ms, 0 in refill_boxes)
    ✓ refill plan by user            userId_status                        keys 0 docs 0 → 0 (0 ms, 0 in refill_plans)
    ✓ reviews list per product       productId_status_createdAt           keys 0 docs 0 → 0 (0 ms, 0 in reviews)
    ✓ top reviews                    status_rating_createdAt              keys 0 docs 0 → 0 (0 ms, 0 in reviews)
    ✓ search products $text          products_text                        keys 3 docs 6 → 3 (0 ms, 4 in products)
    ✓ search tips $text              tips_text                            keys 1 docs 2 → 1 (0 ms, 7 in tips)
    ✓ outbox claim                   status_availableAt                   keys 0 docs 0 → 0 (0 ms, 8 in outbox_events)
    ✓ reservations expiry            status_expiresAt                     keys 0 docs 0 → 0 (0 ms, 1 in stock_reservations)
    ✓ refresh token lookup           tokenHash_unique                     keys 0 docs 0 → 0 (0 ms, 2 in refresh_tokens)

    All hot queries use an index.

## Follow-ups

- Run k6 on staging with production-like Mongo (Atlas M10+) and Redis, from a separate machine, at 50 VUs or more.
- Add `db:explain -- --strict` to CI against a seeded database.
- Watch the cache hit rate after launch. A low rate means invalidations are too frequent (e.g. stock flapping around the low-stock threshold).
