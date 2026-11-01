import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import type { NextConfig } from "next";

// The monorepo keeps one .env at the repo root. Take just the web's keys from
// it (not NODE_ENV etc.); variables already set in the environment win.
const rootEnv = resolve(__dirname, "../../.env");
if (existsSync(rootEnv)) {
  const vars = parseEnv(readFileSync(rootEnv, "utf8"));
  for (const key of ["API_ORIGIN", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_MAPS_API_KEY", "NEXT_REVALIDATE_SECRET", "REFILL_CHECKOUT_ENABLED", "FREE_DELIVERY", "COD_ENABLED", "EXPRESS_DELIVERY_ENABLED", "MSG91_WIDGET_ID", "MSG91_WIDGET_TOKEN"]) {
    if (!process.env[key] && vars[key]) process.env[key] = vars[key];
  }
}

// NestJS API origin. The browser always calls same-origin /api/*, so auth
// cookies stay first-party (see docs/eswear-backend-architecture.md §3).
const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:4000";

// T20 security headers. A script-src CSP needs per-request nonces (Next inline
// scripts, Razorpay Checkout, Google Maps/Identity), so this sets only the
// directives that don't: no framing, no plugins, forms post to us.
const SECURITY_HEADERS = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(self)" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  // Docker image (apps/web/Dockerfile, AWS): a self-contained server.js. The
  // monorepo root is the tracing root so packages/shared is included.
  ...(process.env.NEXT_STANDALONE === "1"
    ? { output: "standalone" as const, outputFileTracingRoot: resolve(__dirname, "../..") }
    : {}),
  cacheComponents: true,
  // Google Identity Services needs the OAuth client id in the browser (it's public).
  env: {
    NEXT_PUBLIC_GOOGLE_CLIENT_ID: process.env.GOOGLE_OAUTH_CLIENT_ID ?? "",
    // Same switch as the API's Refill checkout (lib/features.ts). Off unless set.
    NEXT_PUBLIC_REFILL_ENABLED: process.env.REFILL_CHECKOUT_ENABLED === "true" ? "true" : "false",
    // Same launch rules as the API (config/env.schema.ts): free delivery, no COD, no express.
    NEXT_PUBLIC_FREE_DELIVERY: process.env.FREE_DELIVERY === "false" ? "false" : "true",
    NEXT_PUBLIC_COD_ENABLED: process.env.COD_ENABLED === "true" ? "true" : "false",
    NEXT_PUBLIC_EXPRESS_DELIVERY_ENABLED: process.env.EXPRESS_DELIVERY_ENABLED === "true" ? "true" : "false",
    // MSG91 OTP Widget (public id + token; the secret auth key stays on the API).
    NEXT_PUBLIC_MSG91_WIDGET_ID: process.env.MSG91_WIDGET_ID ?? "",
    NEXT_PUBLIC_MSG91_WIDGET_TOKEN: process.env.MSG91_WIDGET_TOKEN ?? "",
  },
  partialPrefetching: true,
  // `next dev` through an ngrok tunnel (testing live Razorpay on an https
  // address before deploying). Dev server only; ignored by production builds.
  allowedDevOrigins: ["*.ngrok-free.dev", "*.ngrok-free.app"],
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // Product pages moved under /shop (old links, emails, search results). The
  // slug pattern has no dot, so the photos in /public/products still load.
  async redirects() {
    return [{ source: "/products/:slug([a-z0-9-]+)", destination: "/shop/:slug", permanent: true }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Plain rewrites run after the filesystem, so Next's own route handlers
  // (e.g. /api/places/*) still win; everything else goes to the API.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_ORIGIN}/:path*` }];
  },
};

export default nextConfig;
