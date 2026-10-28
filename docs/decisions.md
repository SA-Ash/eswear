# ØSwear — Decisions (T00)

Source of truth for the rules later tasks build on: pricing (T09), returns (T14), Refill billing (T15), reviews (T17), providers (T05/T11/T12).

Status legend:

- **Decided**: matches what the built frontend already shows customers; implement exactly this.
- **Default assumed**: a sensible default so coding isn't blocked; **confirm before the task that uses it**.
- **Open**: needs a business answer; the listed task is blocked on it.

Last updated: 2026-10-22.

---

## 1. Pricing rules (blocks T09)

All amounts are INR, **GST-inclusive** (MRP and every displayed price include tax). The backend stores integer paise.

### 1.1 Formula — Decided (from the frontend), rounding Default assumed

Per line, in this order:

```
MRP                         ₹1,499 per pair (all three styles)
 − sale discount            active sale % of MRP  (currently 40% on every brief; not on accessories)
 = sale price
 − plan discount            one-time 3-pack: 10% of sale price
                            Refill Plan (1 pair or a 3-pack box): 15% of sale price
                            (these do NOT stack: a Refill 3-pack gets 15%, not 10% + 15%)
 = line price
 − coupon                   % of the items total after plan discounts (SHIELD10, WELCOME10: 10%)
 + delivery                 see 1.2
 + COD fee                  ₹49 (COD not allowed if the cart has a Refill item)
 − store credit             applied last, up to the total
 = total (GST inclusive)
```

**Rounding (Default assumed):** round each pair's sale price, and each line's plan price, **to whole rupees, half up**. This is what the screens show (₹899, ₹764, ₹2,292). Coupons round to whole rupees on the items total. The engine keeps paise so it can switch to paise-level rounding later without data changes.

### 1.2 Delivery — **Open (conflict)**

| Source            | Standard                                                 | Express |
| ----------------- | -------------------------------------------------------- | ------- |
| Architecture §7.1 | Free always                                              | ₹99     |
| Built frontend    | Free when items total (after discounts) ≥ ₹999, else ₹79 | ₹99     |

**Default assumed:** the frontend rule (free over ₹999, else ₹79), since it's what customers see. Confirm before T09/T11.

### 1.3 Worked examples (golden tests for T09)

| #   | Cart                                                   | Calculation                                                               | Total                                        |
| --- | ------------------------------------------------------ | ------------------------------------------------------------------------- | -------------------------------------------- |
| A   | 1 × Shield Boxer Brief, one-time                       | 1,499 − 40% → **899**; under ₹999 → +79 delivery                          | **₹978**                                     |
| B   | 1 × 3-pack, one-time                                   | 3 × 899 = 2,697 − 10% = 2,427.3 → **2,427**; free delivery                | **₹2,427**                                   |
| C   | 1 × pair on Refill                                     | 899 − 15% = 764.15 → **764**; under ₹999 → +79                            | **₹843**                                     |
| D   | Refill 3-pack box + wash bag (the cart on the screens) | MRP 4,497 + 199 = **4,696**; sale −1,800; Refill extra −405 → 2,292 + 199 | **₹2,491**                                   |
| E   | D + coupon SHIELD10                                    | 10% of 2,491 = 249.1 → 249                                                | **₹2,242**                                   |
| F   | B + Express + COD                                      | 2,427 + 99 + 49                                                           | **₹2,575**                                   |
| G   | C with COD                                             | —                                                                         | Rejected: COD not allowed with a Refill item |

The **Refill box price is ₹2,292** (3 pairs). The ₹3,822 figure on older screens is the pre-sale price; past orders keep their historical prices.

### 1.4 Coupons — Default assumed

| Code        | Rule                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------ |
| `SHIELD10`  | 10% off items total, no minimum, any order                                                       |
| `WELCOME10` | 10% off, **first order only**, one use per customer, created at sign-up (T09 hooks into sign-up) |

---

## 2. GST — **Open (needs your CA)**

- Assumed HSN: **6107** (men's knitted underpants/briefs); wash bag: confirm separately.
- The apparel GST slab depends on the per-piece price and changed in 2025. **Do not hard-code a rate until the CA confirms** the HSN and slabs; T09 reads them from config.
- Prices stay GST-inclusive; invoices break out taxable value and tax per line.

## 3. Returns — 60-night trial (blocks T14) — Default assumed

From the site copy ("60-night wear trial. If they're not your favourite pair, send them back worn."):

- Returns accepted within **60 nights of delivery**, **worn** items included.
- Free reverse pickup (Shiprocket reverse shipment).
- Refund to the **original payment method** by default; **store credit** offered as an option.
- Returned worn items are **not restocked** (written off); unworn/unopened items are restocked.
- **Exchanges: not in v1** (customer returns and reorders).
- One trial per customer per style is common to prevent abuse; **confirm** whether to limit.

## 4. Refill payments (blocks T15) — Default assumed

- **Razorpay recurring payments with a token/mandate** (card e-mandate or UPI AutoPay), charged by our worker on the box date — **not** Razorpay Subscriptions, because the box amount changes whenever the customer edits the box (Subscriptions need fixed plan amounts).
- Mandate max amount: set to cover the largest box (6 pairs at Refill price) plus a margin.
- UPI AutoPay: charges above the no-OTP limit need customer authentication; the current box (₹2,292) is well under it. **Confirm the current limit with Razorpay** during account setup.
- Failed charge: retry 3 times over 72 hours, then pause the plan as `payment_failed` (architecture §7.4).

## 5. Reviews (blocks T17) — Default assumed

- **One review per customer per product** (architecture assumption). Editing replaces it.
- "Verified buyer" = the customer has a **delivered** order containing that product.
- Reviews are **moderated** (pending → approved) before showing.
- Customers can delete their own review (the frontend already offers this).

## 6. Product claims and lab data — **Open**

- The home page says **silver-plated polyamide**; the Science page says **stainless steel core**. Pick one from the real fabric spec.
- Lab figures on the Science page are **placeholders**. `lab_results` and `lab_reports` (T18) must be seeded from the **actual test report** (standard, lab, bands, dB, % blocked, after-wash figures).
- The 2024 WHO-commissioned review (Kenny et al., _Environ Int_) rates the evidence on phone RF and male fertility as very uncertain; marketing copy should be reviewed against the references on the Science page.

## 7. Providers — Default assumed

| Need               | Choice                                                                                                                                        | Notes                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| SMS OTP + WhatsApp | **MSG91** (both channels, one vendor)                                                                                                         | Gupshup is the alternative. SMS needs **DLT registration + template approval** (can take 1–2 weeks: start now). |
| Email              | **Resend** to start; SES later if volume grows                                                                                                | Needs domain verification (SPF, DKIM) on eswear.in. Local dev uses Mailpit.                                     |
| Payments           | **Razorpay**                                                                                                                                  | Test keys first; enable recurring payments.                                                                     |
| Shipping           | **Shiprocket**                                                                                                                                | API user + pickup address (the Hyderabad office).                                                               |
| Address search     | **Google Places / Geocoding**                                                                                                                 | Browser-restricted key; the frontend already falls back to OpenStreetMap without a key.                         |
| Database           | **MongoDB Atlas**, Mumbai (`ap-south-1`)                                                                                                      | M10+ for production; replica set required (transactions).                                                       |
| Cache/queues       | **Upstash Redis** (or ElastiCache)                                                                                                            |                                                                                                                 |
| Files              | **AWS S3**, `ap-south-1`                                                                                                                      | Review photos, avatars, invoices, lab reports.                                                                  |
| Errors             | **Sentry**                                                                                                                                    | API + worker + web.                                                                                             |
| Hosting (prod)     | **AWS**: one EC2 `t4g.small` in Mumbai running Caddy + website + API + worker + Redis (Docker Compose) · **ECR** (images) · **SSM** (deploys) | Replaced Render/Vercel (2026-10-28). Setup: `docs/deploy/aws.md`, files in `infra/aws/`.                        |

## 8. Accounts and credentials — **To do (you)**

These need a person with company details and access to eswear.in DNS. Store every credential in a password manager; the variable names are already in `.env.example`.

| Account                                                                              | Status      | Variables                                                           |
| ------------------------------------------------------------------------------------ | ----------- | ------------------------------------------------------------------- |
| Razorpay (test mode, recurring enabled, webhook secret)                              | Not started | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| MSG91 (DLT entity + OTP template, WhatsApp templates: OTP, order confirmed, shipped) | Not started | `MSG91_AUTH_KEY`, `MSG91_SENDER_ID`, `MSG91_DLT_ENTITY_ID`          |
| Resend (domain verified)                                                             | Not started | `RESEND_API_KEY`, `EMAIL_FROM`                                      |
| Google OAuth client (web)                                                            | Not started | `GOOGLE_OAUTH_CLIENT_ID`                                            |
| Google Maps (Places API (New) + Geocoding)                                           | Not started | `GOOGLE_MAPS_API_KEY`                                               |
| Shiprocket (API user, pickup address, webhook token)                                 | Not started | `SHIPROCKET_*`                                                      |
| MongoDB Atlas (staging + production, Mumbai)                                         | Not started | `MONGO_URL`                                                         |
| AWS (S3 bucket, IAM user)                                                            | Not started | `S3_*`                                                              |
| Upstash Redis                                                                        | Not started | `REDIS_URL`                                                         |
| Sentry                                                                               | Not started | `SENTRY_DSN`                                                        |
| AWS (EC2, ECR, S3, SSM, IAM)                                                         | Not started | `AWS_*` GitHub secrets/variables (`docs/deploy/aws.md`)             |
