# Production launch (T21): eswear.in

The layout, the same as staging (`docs/deploy/staging.md`) but with production accounts:

| Part                                     | Where                                      | Address                                  |
| ---------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| Website (Next.js)                        | **Vercel**                                 | `https://eswear.in` (+ `www` → redirect) |
| API                                      | **Render** web service (Docker image)      | `https://api.eswear.in`                  |
| Worker (jobs, emails, crons)             | **Render** background worker (same image)  | none                                     |
| Database                                 | **MongoDB Atlas** (Mumbai)                 | the cluster you have                     |
| Redis                                    | **Upstash** (Mumbai)                       | `rediss://…`                             |
| Files (avatars, review photos, invoices) | **AWS S3** `ap-south-1` (or Cloudflare R2) | none                                     |
| Images / deploys                         | **GitHub** Actions + GHCR                  | `SA-Ash/iswear`                          |

The browser only ever talks to `eswear.in`: Next.js proxies `/api/*` to the API, so login cookies stay on one site.

Work through the sections in order. ☐ = your action in a dashboard.

---

## 0. Before you start: what blocks a real launch

| Service                                             | Why it matters                                                             | If it isn't ready                                                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Resend** (email) with `eswear.in` verified        | Email OTPs (sign-up, login reset), order emails                            | Required: without it nobody receives codes.                                                                                 |
| **MSG91** (SMS, DLT-approved OTP template)          | Phone OTPs; checkout requires a **verified mobile number**                 | Phone sign-up and checkout for email-registered customers stop at "verify your mobile". DLT approval takes days: start now. |
| **Shiprocket** (API user + pickup location)         | Creates real shipments and tracking                                        | Production refuses to start without it, unless `SHIPPING_ALLOW_MOCK=true` (then orders must be shipped by hand).            |
| **Razorpay** live, website **eswear.in** registered | Live payments (UPI QR / cards) only work from the registered site          | Payments fail with "website does not match".                                                                                |
| **AWS S3** bucket                                   | Production refuses local disk (the server's disk is wiped on every deploy) | Required.                                                                                                                   |

---

## 1. Data stores

1. ☐ **Atlas** (already exists): Network Access → allow `0.0.0.0/0` (Render has no fixed IP on its standard plans; the database password protects it), or Render's static outbound IPs on paid plans. Create a **separate database name** for production in the URL, e.g. `…mongodb.net/eswear_prod?retryWrites=true&w=majority` (the one used for testing stays as it is). Turn on **Backup** (continuous, if the tier allows).
2. ☐ **Upstash**: create Redis → region **Mumbai (ap-south-1)** → **eviction off** → copy the `rediss://default:…@….upstash.io:6379` URL.
3. ☐ **S3**: bucket `eswear-prod-uploads` in `ap-south-1`, _Block all public access_ on (the API hands out signed links), versioning on. IAM user `eswear-prod-api` with access only to that bucket (`s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on `arn:aws:s3:::eswear-prod-uploads/*`); create an access key. CORS on the bucket: allow `PUT` from `https://eswear.in` (browser uploads go straight to S3).

## 2. API and worker (Render)

1. ☐ Render → New → **Web Service** → "Deploy an existing image" → `ghcr.io/sa-ash/eswear-server:production` (the first deploy in §5 publishes it; make the GHCR package readable: Render → Settings → Registry credentials → a GitHub token with `read:packages`).
   - Name `eswear-api` · region **Singapore** (closest to India) · plan Starter or above · command: _(default, `api`)_ · health check path `/ready` · port `4000`.
2. ☐ Render → New → **Background Worker**, same image, **command `worker`**, same region and environment variables.
3. ☐ Environment variables (both services; an env group is easiest):

```bash
NODE_ENV=production
API_PORT=4000
WEB_URL=https://eswear.in
WEB_ORIGINS=https://eswear.in,https://www.eswear.in
MONGO_URL=mongodb+srv://…/eswear_prod?retryWrites=true&w=majority
REDIS_URL=rediss://default:…@….upstash.io:6379
REDIS_PREFIX=eswear-prod
JWT_ACCESS_SECRET=<openssl rand -base64 48>
JWT_SIGNUP_SECRET=<a different openssl rand -base64 48>

EMAIL_PROVIDER=resend
RESEND_API_KEY=re_…
EMAIL_FROM=SWEAR <hello@eswear.in>
SMS_PROVIDER=msg91
MSG91_AUTH_KEY=…
MSG91_OTP_TEMPLATE_ID=…
WHATSAPP_PROVIDER=console          # msg91 + MSG91_WHATSAPP_NUMBER once WhatsApp is approved
NOTIFICATIONS_ALLOW_DEV_PROVIDERS=true   # only because WhatsApp is still "console"; remove once it's msg91

PAYMENTS_PROVIDER=razorpay
RAZORPAY_KEY_ID=rzp_live_…
RAZORPAY_KEY_SECRET=…
RAZORPAY_WEBHOOK_SECRET=<openssl rand -hex 24, also typed into Razorpay §6>
REFILL_CHECKOUT_ENABLED=false

SHIPPING_PROVIDER=shiprocket
SHIPROCKET_EMAIL=…
SHIPROCKET_PASSWORD=…
SHIPROCKET_PICKUP_LOCATION=<exact name from Shiprocket>
SHIPROCKET_WEBHOOK_TOKEN=<openssl rand -hex 24>
SHIPPING_PICKUP_PIN=500032

STORAGE_DRIVER=s3
S3_BUCKET=eswear-prod-uploads
S3_REGION=ap-south-1
S3_ACCESS_KEY_ID=…
S3_SECRET_ACCESS_KEY=…

NEXT_REVALIDATE_URL=https://eswear.in/api/revalidate
NEXT_REVALIDATE_SECRET=<openssl rand -hex 24, same value on Vercel>
GOOGLE_OAUTH_CLIENT_ID=….apps.googleusercontent.com
CONTACT_INBOX=sales@eswear.in
INVOICE_SELLER_GSTIN=<the real GSTIN>

# Observability (optional but recommended)
SENTRY_DSN=…
SENTRY_ENVIRONMENT=production
ALERT_EMAIL=<ops inbox>
READY_CHECK_URL=https://api.eswear.in/ready
```

Missing or contradictory values stop the server at startup with a clear message (`config/env.schema.ts`): read the Render logs if a deploy doesn't come up.

4. ☐ Custom domain on the API service: `api.eswear.in` (Render shows the DNS record to add in §4).
5. ☐ Copy each service's **Deploy Hook URL** (Settings → Deploy Hook) for §5.

## 3. Website (Vercel)

1. ☐ Vercel → Add New → Project → import `SA-Ash/iswear` → **Root Directory `apps/web`** (framework: Next.js; it detects pnpm and the monorepo).
2. ☐ Environment variables (Production):

```bash
API_ORIGIN=https://api.eswear.in
GOOGLE_OAUTH_CLIENT_ID=….apps.googleusercontent.com
GOOGLE_MAPS_API_KEY=…            # Places API; restrict the key to https://eswear.in/*
NEXT_REVALIDATE_SECRET=<same as on Render>
REFILL_CHECKOUT_ENABLED=false
```

3. ☐ Domains: add `eswear.in` and `www.eswear.in` (set `www` to redirect to `eswear.in`).
4. ☐ Account → Tokens → create one; from `vercel link` (or Project → Settings) note the **Org ID** and **Project ID**.
5. Turn off Vercel's own Git auto-deploys for `main` (Project → Settings → Git → _Ignored Build Step_: `exit 0`) so production only changes through §5 with approval.

## 4. DNS (at the registrar, e.g. Hostinger)

☐ Lower the TTL to 300 a day before, then:

| Name            | Type             | Value                                                              |
| --------------- | ---------------- | ------------------------------------------------------------------ |
| `@` (eswear.in) | A                | the IP Vercel shows (currently `76.76.21.21`)                      |
| `www`           | CNAME            | `cname.vercel-dns.com`                                             |
| `api`           | CNAME            | the `….onrender.com` host Render shows                             |
| Resend records  | TXT / MX / CNAME | as listed in Resend → Domains → eswear.in (SPF, DKIM, return-path) |

Remove the old Hostinger website's `A` record for `@` / `www` (keep MX records if email is hosted there). SSL certificates are issued automatically by Vercel and Render once DNS points at them (minutes).

**Old Hostinger pages (SEO):** send the list of old URLs that get traffic (Search Console → Pages, or Hostinger's page list) and they'll be added as permanent redirects in `apps/web/next.config.ts`.

## 5. GitHub and the first deploy

1. ☐ Repo → Settings → Environments → **New environment `production`** → _Required reviewers_: you (and/or the owner). Add:

| Kind     | Name                                                 | Value                                      |
| -------- | ---------------------------------------------------- | ------------------------------------------ |
| Secret   | `PRODUCTION_MONGO_URL`                               | the production Atlas URL (runs migrations) |
| Secret   | `PRODUCTION_API_DEPLOY_HOOK`                         | Render api deploy hook                     |
| Secret   | `PRODUCTION_WORKER_DEPLOY_HOOK`                      | Render worker deploy hook                  |
| Secret   | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | from §3                                    |
| Variable | `PRODUCTION_API_URL`                                 | `https://api.eswear.in`                    |
| Variable | `PRODUCTION_WEB_URL`                                 | `https://eswear.in`                        |

2. ☐ Repo → Settings → Variables → **`PRODUCTION_ENABLED=true`**.
3. Merge the launch branch into `main` (CI must be green).
4. ☐ Actions → **CI** → _Run workflow_ (branch `main`) → approve the **production** deployment when asked. It builds and pushes the server image, runs migrations, redeploys api + worker, deploys the website, and waits for `https://api.eswear.in/ready`.
5. **Seed once** (catalog in the launch range, stock, the launch sale, coupons, tips, FAQs): Render → `eswear-api` → **Shell** → `./docker-entrypoint.sh seed`.

## 6. Live integrations

1. ☐ **Razorpay** (Live Mode):
   - Account & Settings → **Website and app details**: `https://eswear.in`.
   - Webhooks → add `https://api.eswear.in/v1/webhooks/razorpay`, secret = `RAZORPAY_WEBHOOK_SECRET`, events `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`. Delete the ngrok webhook used in development.
   - Payment Methods: UPI, cards, net banking, wallets on; Payment Capture → automatic.
2. ☐ **Shiprocket**: Settings → API → webhooks: URL `https://api.eswear.in/v1/webhooks/courier-updates` (Shiprocket refuses URLs containing "shiprocket"), token = `SHIPROCKET_WEBHOOK_TOKEN`.
3. ☐ **Google Cloud** → OAuth client → Authorised JavaScript origins: add `https://eswear.in`.
4. ☐ **Resend**: domain `eswear.in` verified (green) before launch.

## 7. Smoke test with real money

On `https://eswear.in`, as a customer:

1. Sign up with email (code arrives) and with a phone number (SMS arrives); log out and in; Google sign-in.
2. Add a Shield Boxer Brief to the cart; at checkout verify the mobile number; pay **₹1+ with UPI QR**, then another with a **card**; place one **COD** order.
3. Each order shows **Paid/Confirmed**, the confirmation email arrives, Render logs show the webhook (`200`), Shiprocket shows the shipment.
4. Refund one payment (`pnpm --filter @eswear/server refund:manual -- --order ES-… --amount … --reason "launch test"` from a Render shell: `node dist/scripts/manual-refund.js --order …`), confirm `refund.processed` arrives.
5. Contact form, newsletter confirmation email, review submission (then approve with `node dist/scripts/moderate-reviews.js --approve <id>` in a Render shell).

Done when a real order is placed, shipped and refunded end to end.

## 8. Launch day and rollback

- **Watch:**
  - Render logs (api + worker);
  - Sentry;
  - the alert inbox;
  - Razorpay → Webhooks → delivery status;
  - `https://api.eswear.in/ready`.
- **Roll back the code:** Render → service → **Rollback** to the previous image (both api and worker); Vercel → Deployments → previous → **Promote to Production**. Migrations only add collections and indexes, so the previous version runs against the new database.
- **Roll back the data:**
  - Atlas point-in-time restore into a **new** cluster;
  - follow `docs/runbooks/backup-restore.md`.
- **Pause selling without taking the site down:** set the launch SKUs' stock to 0 (`node dist/scripts/adjust-stock.js --sku … --remove …` in a Render shell). Products show "Sold out" and nothing can be bought. Production refuses the mock payment provider, so stock is the switch.
