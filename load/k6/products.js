// k6 run load/k6/products.js   (API_URL=https://staging-api.eswear.in k6 run …)
import http from "k6/http";
import { check } from "k6";

const API = (__ENV.API_URL || "http://localhost:4000").replace(/\/$/, "");
const SLUGS = ["shield-boxer-brief", "shield-trunk", "shield-long-brief"];

export const options = {
  scenarios: {
    browse: { executor: "ramping-vus", stages: [{ duration: "30s", target: 50 }, { duration: "2m", target: 50 }, { duration: "15s", target: 0 }] },
  },
  thresholds: {
    "http_req_duration{name:product}": ["p(95)<200"],
    "http_req_duration{name:list}": ["p(95)<200"],
    http_req_failed: ["rate<0.01"],
  },
};

export default function () {
  const slug = SLUGS[Math.floor(Math.random() * SLUGS.length)];
  const p = http.get(`${API}/v1/products/${slug}`, { tags: { name: "product" } });
  check(p, { "product 200": (r) => r.status === 200 });
  const l = http.get(`${API}/v1/products`, { tags: { name: "list" } });
  check(l, { "list 200": (r) => r.status === 200 });
}
