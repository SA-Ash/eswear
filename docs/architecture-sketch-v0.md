                ┌───────────────────────────────┐
                │ Frontend                      │
                │ storefront + customer portal  │
                └───────────────┬───────────────┘
                                │ REST /v1 (OpenAPI, typed api-client)
┌───────────────────────────────▼────────────────────────────────┐
│                     API process (NestJS)                       │
│                                                                │
│  auth · users · addresses · catalog · inventory · cart ·       │
│  pricing · checkout · orders · payments · refill · shipping ·  │
│  reviews · wishlist · content · support · search ·             │
│  notifications                                                 │
└───────┬───────────────────────┬───────────────────────▲────────┘
        │ read/write            │ outbox → jobs         │ webhooks
┌───────▼──────┐        ┌───────▼───────┐               │ (Razorpay,
│  PostgreSQL  │◄───────┤     Redis     │               │  Shiprocket)
│ (all data +  │        │ BullMQ queues │               │
│ outbox table)│        │ OTP · cache   │               │
└───────▲──────┘        └───────┬───────┘               │
        │                       │                       │
┌───────┴───────────────────────▼───────────────────────┴────────┐
│             Worker process (same codebase)                     │
│                                                                │
│  Cron: refill lock (T-3d) · refill charge + order (T) ·        │
│        cart/reservation expiry · sale expiry                   │
│  Jobs: email/SMS/WhatsApp · invoice PDFs · webhook processing  │
│        shipment creation + tracking sync · back-in-stock       │
└────────────────────────────────────────────────────────────────┘

External:  Razorpay (payments, UPI AutoPay for Refill, refunds)
           MSG91/Gupshup (OTP SMS + WhatsApp) · SES/Resend (email)
           Shiprocket (shipping, ETAs, tracking) · Google Places/Geocoding
           S3 (review photos, invoices, lab
