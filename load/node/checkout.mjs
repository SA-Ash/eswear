// Checkout flow with mock payments: sign up (OTP read from Mailpit), add to
// cart, POST /checkout, capture via the dev simulator, poll the status.
// Needs the dev stack (PAYMENTS_PROVIDER=mock, EMAIL_PROVIDER=smtp → Mailpit).
//   node load/node/checkout.mjs --users 5 --orders 3
import { randomUUID } from "node:crypto";
import { MAILPIT, Recorder, arg, client } from "./lib.mjs";

const users = Number(arg("users", 5));
const orders = Number(arg("orders", 3)); // per user; the API allows 10 checkouts / 10 min per user
const rec = new Recorder();
const run = randomUUID().slice(0, 8);
const ADDRESS = {
  label: "home",
  name: "Load Test",
  phone: "9876543210",
  line1: "FNO 303, Fortune Greenview",
  line2: "Military Dairy Farm Rd",
  city: "Hyderabad",
  state: "Telangana",
  pin: "500010",
};

async function otp(email) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}&limit=1`);
    const m = (await r.json()).messages?.[0];
    const code = m?.Snippet?.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`No OTP email for ${email}`);
}

async function signUp(n) {
  const email = `load-${run}-${n}@example.com`;
  const c = client(`10.77.${n}.9`);
  await c.call(rec, "signup (setup)", "POST", "/auth/otp/send", { purpose: "signup", target: email });
  const code = await otp(email);
  const v = await c.call(rec, "signup (setup)", "POST", "/auth/otp/verify", { purpose: "signup", target: email, code });
  await c.call(rec, "signup (setup)", "POST", "/auth/signup", { signupToken: v.body.token, password: "Shield2026!load" });
  return { c, email };
}

async function buy({ c, email }) {
  await c.call(rec, "POST /cart/items", "POST", "/cart/items", { purchaseType: "single", picks: ["SBB-5-BLK-M"] });
  const body = { address: ADDRESS, contact: { email, phone: "9876543210" }, delivery: "standard", paymentMethod: "upi" };
  const o = await c.call(rec, "POST /checkout", "POST", "/checkout", body, { "idempotency-key": randomUUID() });
  if (!o.body?.payment) throw new Error(`checkout failed: ${JSON.stringify(o.body)}`);
  await c.call(rec, "dev capture", "POST", `/dev/payments/${o.body.payment.razorpayOrderId}/capture`, { method: "upi" });
  for (let i = 0; i < 40; i++) {
    const s = await c.call(rec, "GET /checkout/:id/status", "GET", `/checkout/${o.body.orderId}/status`);
    if (["paid", "processing"].includes(s.body?.status)) return;
    await new Promise((res) => setTimeout(res, 100));
  }
  throw new Error("order never paid");
}

const t0 = Date.now();
const people = await Promise.all(Array.from({ length: users }, (_, n) => signUp(n)));
const t1 = Date.now();
let failures = 0;
await Promise.all(
  people.map(async (p) => {
    for (let i = 0; i < orders; i++) await buy(p).catch((e) => (failures++, console.error(e.message)));
  }),
);
const seconds = (Date.now() - t1) / 1000;
console.log(`\n${users} users × ${orders} orders (sign-up ${((t1 - t0) / 1000).toFixed(1)} s, checkout phase ${seconds.toFixed(1)} s), ${failures} failed flows`);
const failed = rec.report(seconds, { "POST /checkout": 800 });
process.exit(failed || failures ? 1 : 0);
