// Product page APIs: detail + list (+ the pricing preview the page calls).
//   node load/node/products.mjs --vus 20 --seconds 30
import { API, Recorder, arg, run, timed } from "./lib.mjs";

const vus = Number(arg("vus", 20));
const seconds = Number(arg("seconds", 30));
const SLUGS = ["shield-boxer-brief", "shield-trunk", "shield-long-brief"];
const rec = new Recorder();

// Warm the cache once, like real traffic would.
for (const s of SLUGS) await fetch(`${API}/v1/products/${s}`);
await fetch(`${API}/v1/products`);

await run({
  vus,
  seconds,
  step: async (vu, i) => {
    const ip = { "x-forwarded-for": `10.9.${vu}.${i % 250}` };
    await timed(rec, "GET /products/:slug", `${API}/v1/products/${SLUGS[(vu + i) % SLUGS.length]}`, { headers: ip });
    await timed(rec, "GET /products", `${API}/v1/products`, { headers: ip });
  },
});

console.log(`\n${vus} VUs × ${seconds} s against ${API}`);
const failed = rec.report(seconds, { "GET /products/:slug": 200, "GET /products": 200 });
process.exit(failed ? 1 : 0);
