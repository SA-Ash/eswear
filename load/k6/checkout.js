// Checkout with mock payments (staging with PAYMENTS_PROVIDER=mock + Mailpit, or dev).
//   USERS=20 k6 run load/k6/checkout.js
import http from "k6/http";
import { check, sleep } from "k6";
import exec from "k6/execution";

const API = (__ENV.API_URL || "http://localhost:4000").replace(/\/$/, "");
const MAILPIT = (__ENV.MAILPIT_URL || "http://localhost:8025").replace(/\/$/, "");
const USERS = Number(__ENV.USERS || 20);
const ADDRESS = {
  label: "home", name: "Load Test", phone: "9876543210", line1: "FNO 303, Fortune Greenview",
  line2: "Military Dairy Farm Rd", city: "Hyderabad", state: "Telangana", pin: "500010",
};
const json = (ip) => ({ headers: { "Content-Type": "application/json", "X-Forwarded-For": ip } });

export const options = {
  scenarios: { buy: { executor: "per-vu-iterations", vus: USERS, iterations: 3, maxDuration: "5m" } },
  thresholds: { "http_req_duration{name:checkout}": ["p(95)<800"], checks: ["rate>0.99"] },
};

function otp(email) {
  for (let i = 0; i < 40; i++) {
    const r = http.get(`${MAILPIT}/api/v1/search?query=to:${email}&limit=1`);
    const m = (r.json("messages") || [])[0];
    const code = m && (m.Snippet.match(/\b(\d{6})\b/) || [])[1];
    if (code) return code;
    sleep(0.25);
  }
  throw new Error(`no OTP for ${email}`);
}

export default function () {
  const vu = exec.vu.idInTest;
  const ip = `10.88.${vu % 250}.${Math.floor(vu / 250)}`;
  const email = `k6-${exec.scenario.startTime}-${vu}@example.com`;
  if (exec.vu.iterationInScenario === 0) {
    http.post(`${API}/v1/auth/otp/send`, JSON.stringify({ purpose: "signup", target: email }), json(ip));
    const v = http.post(`${API}/v1/auth/otp/verify`, JSON.stringify({ purpose: "signup", target: email, code: otp(email) }), json(ip));
    http.post(`${API}/v1/auth/signup`, JSON.stringify({ signupToken: v.json("token"), password: "Shield2026!load" }), json(ip));
  }
  http.post(`${API}/v1/cart/items`, JSON.stringify({ purchaseType: "single", picks: ["SBB-5-BLK-M"] }), json(ip));
  const body = { address: ADDRESS, contact: { email, phone: "9876543210" }, delivery: "standard", paymentMethod: "upi" };
  const params = json(ip);
  params.headers["Idempotency-Key"] = `${email}-${exec.vu.iterationInScenario}`;
  params.tags = { name: "checkout" };
  const o = http.post(`${API}/v1/checkout`, JSON.stringify(body), params);
  check(o, { "checkout 201": (r) => r.status === 201 });
  if (o.status !== 201) return;
  http.post(`${API}/v1/dev/payments/${o.json("payment.razorpayOrderId")}/capture`, JSON.stringify({ method: "upi" }), json(ip));
  let paid = false;
  for (let i = 0; i < 40 && !paid; i++) {
    const s = http.get(`${API}/v1/checkout/${o.json("orderId")}/status`, { headers: { "X-Forwarded-For": ip }, tags: { name: "status" } });
    paid = ["paid", "processing"].includes(s.json("status"));
    if (!paid) sleep(0.1);
  }
  check(paid, { "order paid": (p) => p });
}
