import { z } from "zod";

const bool = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

const csv = z.string().transform((v) =>
  v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

/**
 * Every env var the server reads. The process refuses to start if this
 * doesn't parse. New vars go here, in `.env.example` and in the staging
 * secrets in the same change (see docs/HANDOFF.md).
 */
export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    /** Browser origins allowed to make mutating requests (comma-separated). */
    WEB_ORIGINS: csv.default(["http://localhost:3000"]),
    /**
     * Express "trust proxy": how to find the client IP behind proxies (rate
     * limits). A hop count ("1") or a list such as "loopback, linklocal,
     * uniquelocal" (AWS: Caddy and the website on the private Docker network).
     */
    TRUST_PROXY: z.string().default("1"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

    /** Must point at a replica set (transactions). Database name in the path. */
    MONGO_URL: z.url({ protocol: /^mongodb(\+srv)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    /** Prefix for BullMQ queues and Redis keys, so environments can share a Redis. */
    REDIS_PREFIX: z.string().min(1).default("eswear"),

    /** Serve Swagger UI at /docs. Defaults to on outside production. */
    OPENAPI_UI: bool.optional(),

    OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(50).default(1000),
    OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),

    // ── Notifications (T05) ──
    /** smtp: Mailpit locally / any SMTP server · resend: Resend API · memory: tests. */
    EMAIL_PROVIDER: z.enum(["smtp", "resend", "memory"]).default("smtp"),
    EMAIL_FROM: z.string().min(3).default("ØSwear <hello@eswear.in>"),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).default("smtp://localhost:1025"),
    RESEND_API_KEY: z.string().optional(),
    /** msg91 · console (logs the message; dev) · memory (tests). */
    SMS_PROVIDER: z.enum(["msg91", "console", "memory"]).default("console"),
    WHATSAPP_PROVIDER: z.enum(["msg91", "console", "memory"]).default("console"),
    MSG91_AUTH_KEY: z.string().optional(),
    /** DLT-approved flow/template id for the OTP SMS (variable `otp`). */
    MSG91_OTP_TEMPLATE_ID: z.string().optional(),
    /** WhatsApp Business number registered in MSG91 (digits, with country code). */
    MSG91_WHATSAPP_NUMBER: z.string().optional(),
    /** MSG91 OTP Widget (login codes; MSG91's default template until DLT). Public: also used in the browser. */
    MSG91_WIDGET_ID: z.string().optional(),
    MSG91_WIDGET_TOKEN: z.string().optional(),
    /** DLT template ids for the non-OTP SMS, by template key, e.g. {"order.confirmed":"64f…"}. SMS is skipped for keys without one. */
    MSG91_TEMPLATE_IDS: z
      .string()
      .transform((v, ctx) => {
        try {
          return JSON.parse(v) as Record<string, string>;
        } catch {
          ctx.addIssue({ code: "custom", message: "must be a JSON object" });
          return z.NEVER;
        }
      })
      .default({}),
    /**
     * Lets a production build (e.g. staging before the MSG91 account exists)
     * run with console/memory providers. Never set this in real production.
     */
    NOTIFICATIONS_ALLOW_DEV_PROVIDERS: bool.default(false),

    // ── Auth (T06) ──
    /** Signs 15-minute access tokens (cookie es_at). ≥ 32 chars; required in production. */
    JWT_ACCESS_SECRET: z.string().min(32).optional(),
    /** Signs short-lived sign-up / password-reset tokens. ≥ 32 chars; required in production. */
    JWT_SIGNUP_SECRET: z.string().min(32).optional(),
    /** Google Identity Services web client id; Google sign-in is off without it. */
    GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
    /** Cookie domain, e.g. `.eswear.in`. Empty = host-only cookies (fine behind the Next.js proxy). */
    COOKIE_DOMAIN: z.string().optional(),

    // ── Storage (T07) ──
    /** s3: AWS S3 (or MinIO via S3_ENDPOINT) · local: files on disk served by the API (dev/tests). */
    STORAGE_DRIVER: z.enum(["s3", "local"]).default("local"),
    /** Local driver: where files go (relative paths are from the repo root). */
    STORAGE_LOCAL_DIR: z.string().default(".data/uploads"),
    /** Local driver: URL prefix the browser uses to reach the API (through the Next.js proxy). */
    STORAGE_LOCAL_PUBLIC_BASE: z.string().default("/api/v1"),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default("ap-south-1"),
    /** Only for S3-compatible servers such as MinIO (path-style URLs). */
    S3_ENDPOINT: z.url().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),

    // ── Catalog (T08) ──
    /** Next.js on-demand revalidation route (apps/web /api/revalidate). Unset = skip. */
    NEXT_REVALIDATE_URL: z.url().optional(),
    NEXT_REVALIDATE_SECRET: z.string().min(16).optional(),

    // ── Orders (T13) ──
    /** Public site URL for links in emails/SMS. */
    WEB_URL: z.url().default("http://localhost:3000"),
    /** Seller details printed on GST invoices. **Fill in before launch.** */
    INVOICE_SELLER_NAME: z.string().default("eShieldz Healthcare Technologies Pvt. Ltd."),
    INVOICE_SELLER_ADDRESS: z.string().default("Hyderabad, Telangana"),
    INVOICE_SELLER_STATE: z.string().default("Telangana"),
    INVOICE_SELLER_GSTIN: z.string().default("GSTIN-PENDING"),
    /** Where contact-form messages go (T18). */
    CONTACT_INBOX: z.email().default("sales@eswear.in"),

    // ── Observability (T20) ──
    /** Sentry project DSN. Unset = Sentry off (dev, tests). */
    SENTRY_DSN: z.url().optional(),
    SENTRY_ENVIRONMENT: z.string().optional(),
    /** Share of requests traced (0–1). Errors are always sent. */
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0),
    /** Slack-compatible incoming webhook for ops alerts. */
    ALERT_WEBHOOK_URL: z.url().optional(),
    /** Ops alerts also go to this inbox. */
    ALERT_EMAIL: z.email().optional(),
    /** The same alert (key) is sent at most once per this many seconds. */
    ALERT_THROTTLE_SEC: z.coerce.number().int().min(1).default(900),
    /** Bad webhook signatures within 10 minutes before alerting. */
    ALERT_WEBHOOK_SIGNATURE_FAILURES: z.coerce.number().int().min(1).default(5),
    /** Failed Refill charges in one daily run before alerting. */
    ALERT_REFILL_CHARGE_FAILURES: z.coerce.number().int().min(1).default(5),
    /** Expired reservations released in one run (every minute) before alerting. */
    ALERT_RESERVATION_SPIKE: z.coerce.number().int().min(1).default(50),
    /** Optional URL the worker polls besides its own Mongo/Redis checks, e.g. https://api.eswear.in/ready. */
    READY_CHECK_URL: z.url().optional(),

    // ── Pricing (T09) ──
    /** Overrides the GST table in modules/pricing/gst.ts (JSON by HSN). Unconfirmed until the CA signs off. */
    GST_RULES_JSON: z
      .string()
      .refine((v) => {
        try {
          return typeof JSON.parse(v) === "object";
        } catch {
          return false;
        }
      }, "must be a JSON object")
      .optional(),

    // ── Shipping (T11) ──
    /** shiprocket · mock (deterministic rules, dev/tests; see modules/shipping/mock.provider.ts). */
    SHIPPING_PROVIDER: z.enum(["shiprocket", "mock"]).default("mock"),
    /** Lets a production build (staging before the Shiprocket account exists) use the mock. */
    SHIPPING_ALLOW_MOCK: bool.default(false),
    /** Warehouse / pickup PIN (the Hyderabad office). */
    SHIPPING_PICKUP_PIN: z
      .string()
      .regex(/^[1-9]\d{5}$/)
      .default("500032"),
    SHIPROCKET_BASE_URL: z.url().default("https://apiv2.shiprocket.in/v1/external"),
    SHIPROCKET_EMAIL: z.string().optional(),
    SHIPROCKET_PASSWORD: z.string().optional(),
    /** Pickup location name exactly as set up in the Shiprocket dashboard. */
    SHIPROCKET_PICKUP_LOCATION: z.string().optional(),
    /** Token Shiprocket sends as `x-api-key` on tracking webhooks (≥ 16 chars). */
    SHIPROCKET_WEBHOOK_TOKEN: z.string().min(16).optional(),

    // ── Payments (T12) ──
    /** razorpay · mock (dev/tests: no real money; a dev-only endpoint simulates the webhook). */
    PAYMENTS_PROVIDER: z.enum(["razorpay", "mock"]).default("mock"),
    /** Lets a production build (staging before Razorpay is set up) use the mock. */
    PAYMENTS_ALLOW_MOCK: bool.default(false),
    RAZORPAY_KEY_ID: z.string().optional(),
    RAZORPAY_KEY_SECRET: z.string().optional(),
    /** Webhook secret set in the Razorpay dashboard (X-Razorpay-Signature). */
    RAZORPAY_WEBHOOK_SECRET: z.string().min(8).optional(),
    RAZORPAY_BASE_URL: z.url().default("https://api.razorpay.com/v1"),
    /** Refill items at checkout (needs recurring payments; on since T15). */
    REFILL_CHECKOUT_ENABLED: bool.default(true),
    // ── Delivery & COD (launch rules) ──
    /** Delivery is always free (no standard / express fee). */
    FREE_DELIVERY: bool.default(true),
    /** Cash on delivery offered at checkout. */
    COD_ENABLED: bool.default(false),
    /** A faster, paid "express" option next to standard delivery. */
    EXPRESS_DELIVERY_ENABLED: bool.default(false),
    /** Customer returns (the old 60-night wear trial). Off: underwear is final sale, damage is handled by support. */
    RETURNS_ENABLED: bool.default(false),
    /** Reviews go live as soon as they're sent (no admin portal to approve them yet). Off: pending until moderated. */
    REVIEWS_AUTO_APPROVE: bool.default(true),
    /** Mandate ceiling: the largest box (6 pairs at the Refill price) plus a margin (decisions.md §4). */
    REFILL_MANDATE_MAX_PAISE: z.coerce.number().int().min(100).default(600_000),
  })
  .superRefine((env, ctx) => {
    const need = (cond: boolean, path: keyof typeof env, message: string) => {
      if (cond) ctx.addIssue({ code: "custom", path: [path], message });
    };
    need(
      env.EMAIL_PROVIDER === "resend" && !env.RESEND_API_KEY,
      "RESEND_API_KEY",
      "required when EMAIL_PROVIDER=resend",
    );
    const msg91 = env.SMS_PROVIDER === "msg91" || env.WHATSAPP_PROVIDER === "msg91";
    need(msg91 && !env.MSG91_AUTH_KEY, "MSG91_AUTH_KEY", "required when an MSG91 provider is selected");
    need(
      env.SMS_PROVIDER === "msg91" && !env.MSG91_OTP_TEMPLATE_ID,
      "MSG91_OTP_TEMPLATE_ID",
      "required when SMS_PROVIDER=msg91",
    );
    need(
      env.WHATSAPP_PROVIDER === "msg91" && !env.MSG91_WHATSAPP_NUMBER,
      "MSG91_WHATSAPP_NUMBER",
      "required when WHATSAPP_PROVIDER=msg91",
    );
    need(env.STORAGE_DRIVER === "s3" && !env.S3_BUCKET, "S3_BUCKET", "required when STORAGE_DRIVER=s3");
    const razorpay = env.PAYMENTS_PROVIDER === "razorpay";
    need(razorpay && !env.RAZORPAY_KEY_ID, "RAZORPAY_KEY_ID", "required when PAYMENTS_PROVIDER=razorpay");
    need(
      razorpay && !env.RAZORPAY_KEY_SECRET,
      "RAZORPAY_KEY_SECRET",
      "required when PAYMENTS_PROVIDER=razorpay",
    );
    need(
      razorpay && !env.RAZORPAY_WEBHOOK_SECRET,
      "RAZORPAY_WEBHOOK_SECRET",
      "required when PAYMENTS_PROVIDER=razorpay",
    );
    const shiprocket = env.SHIPPING_PROVIDER === "shiprocket";
    need(
      shiprocket && !env.SHIPROCKET_EMAIL,
      "SHIPROCKET_EMAIL",
      "required when SHIPPING_PROVIDER=shiprocket",
    );
    need(
      shiprocket && !env.SHIPROCKET_PASSWORD,
      "SHIPROCKET_PASSWORD",
      "required when SHIPPING_PROVIDER=shiprocket",
    );
    need(
      shiprocket && !env.SHIPROCKET_PICKUP_LOCATION,
      "SHIPROCKET_PICKUP_LOCATION",
      "required when SHIPPING_PROVIDER=shiprocket",
    );
    if (env.NODE_ENV === "production") {
      need(env.STORAGE_DRIVER === "local", "STORAGE_DRIVER", "must be s3 in production");
      need(
        !shiprocket && !env.SHIPPING_ALLOW_MOCK,
        "SHIPPING_PROVIDER",
        "must be shiprocket in production (or set SHIPPING_ALLOW_MOCK on staging)",
      );
      // The mock provider accepts webhooks signed with a public test secret.
      need(
        !razorpay && !env.PAYMENTS_ALLOW_MOCK,
        "PAYMENTS_PROVIDER",
        "must be razorpay in production (or set PAYMENTS_ALLOW_MOCK on staging)",
      );
      need(!env.JWT_ACCESS_SECRET, "JWT_ACCESS_SECRET", "required in production");
      need(!env.JWT_SIGNUP_SECRET, "JWT_SIGNUP_SECRET", "required in production");
      need(
        !!env.JWT_ACCESS_SECRET && env.JWT_ACCESS_SECRET === env.JWT_SIGNUP_SECRET,
        "JWT_SIGNUP_SECRET",
        "must differ from JWT_ACCESS_SECRET",
      );
    }
    if (env.NODE_ENV === "production" && !env.NOTIFICATIONS_ALLOW_DEV_PROVIDERS) {
      // A console/memory provider in production would silently drop OTPs.
      need(env.EMAIL_PROVIDER === "memory", "EMAIL_PROVIDER", "memory is not allowed in production");
      need(env.SMS_PROVIDER !== "msg91", "SMS_PROVIDER", "must be msg91 in production");
      need(env.WHATSAPP_PROVIDER !== "msg91", "WHATSAPP_PROVIDER", "must be msg91 in production");
    }
  });

export type Env = z.infer<typeof EnvSchema>;
