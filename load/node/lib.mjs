// Tiny dependency-free load generator (fallback when k6 isn't installed).
// Each virtual user runs `step()` in a loop until the duration ends.

export const API = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");
export const MAILPIT = (process.env.MAILPIT_URL ?? "http://localhost:8025").replace(/\/$/, "");

/** p in [0, 100] of a sorted array. */
const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : 0);

export class Recorder {
  constructor() {
    this.samples = new Map();
  }
  add(name, ms, ok) {
    const s = this.samples.get(name) ?? { ms: [], errors: 0 };
    s.ms.push(ms);
    if (!ok) s.errors++;
    this.samples.set(name, s);
  }
  report(seconds, thresholds = {}) {
    let failed = false;
    const rows = [];
    for (const [name, s] of this.samples) {
      const sorted = [...s.ms].sort((a, b) => a - b);
      const p95 = pct(sorted, 95);
      const limit = thresholds[name];
      const pass = limit === undefined || (p95 < limit && s.errors === 0);
      if (!pass) failed = true;
      rows.push({
        name,
        requests: sorted.length,
        rps: +(sorted.length / seconds).toFixed(1),
        p50: +pct(sorted, 50).toFixed(1),
        p95: +p95.toFixed(1),
        p99: +pct(sorted, 99).toFixed(1),
        max: +(sorted.at(-1) ?? 0).toFixed(1),
        errors: s.errors,
        target: limit === undefined ? "" : `p95 < ${limit} ms ${pass ? "✓" : "✗"}`,
      });
    }
    console.table(rows);
    return failed;
  }
}

/** Timed fetch; records under `name`. Returns { res, body, ms }. */
export async function timed(rec, name, url, init = {}, okStatus = (s) => s < 400) {
  const t0 = performance.now();
  let res;
  let body;
  try {
    res = await fetch(url, init);
    const text = await res.text();
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
  } catch (err) {
    rec.add(name, performance.now() - t0, false);
    throw err;
  }
  const ms = performance.now() - t0;
  rec.add(name, ms, okStatus(res.status));
  return { res, body, ms };
}

/** A cookie-jar client with its own client IP (per-IP rate limits mirror real users). */
export function client(ip) {
  const jar = new Map();
  const headers = (extra = {}) => ({
    "content-type": "application/json",
    "x-forwarded-for": ip,
    cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
    ...extra,
  });
  const keep = (res) => {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      jar.set(pair.slice(0, i), pair.slice(i + 1));
    }
  };
  return {
    async call(rec, name, method, path, body, extra) {
      const r = await timed(rec, name, `${API}/v1${path}`, {
        method,
        headers: headers(extra),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      keep(r.res);
      return r;
    },
  };
}

/** Runs `vus` loops of `step(vu, i)` for `seconds`. */
export async function run({ vus, seconds, step }) {
  const end = Date.now() + seconds * 1000;
  await Promise.all(
    Array.from({ length: vus }, async (_, vu) => {
      for (let i = 0; Date.now() < end; i++) {
        try {
          await step(vu, i);
        } catch {
          // recorded as an error by timed()
        }
      }
    }),
  );
}

export const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
