# Load tests (T20)

- `k6/products.js`: product detail and list, ramping to 50 VUs. Threshold: p95 < 200 ms.
- `k6/checkout.js`: sign-up via Mailpit OTP, then cart, checkout (UPI, mock Razorpay), capture and status poll. Threshold: p95 < 800 ms on `/checkout`.
- `node/*.mjs`: the same scenarios without k6 (plain `fetch`, Node 20+).

Results and how to read them: `docs/performance.md`.
