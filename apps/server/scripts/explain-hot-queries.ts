/**
 * Runs `explain("executionStats")` on the hot queries and flags collection
 * scans, in-memory sorts and queries that examine far more documents than
 * they return. Read-only; point it at a database with realistic data.
 *
 *   pnpm --filter @eswear/server db:explain
 *   pnpm --filter @eswear/server db:explain -- --strict   # exit 1 on any warning (CI)
 */
import mongoose, { Types } from "mongoose";
import { loadDotenv } from "../src/config/load-dotenv";

type Plan = Record<string, unknown> & { stage?: string; inputStage?: Plan; inputStages?: Plan[] };

interface HotQuery {
  name: string;
  collection: string;
  filter: Record<string, unknown>;
  sort?: Record<string, unknown>;
  limit?: number;
  projection?: Record<string, unknown>;
  /** Known and accepted (why): reported but not counted as a warning. */
  accepted?: string;
}

const anyId = new Types.ObjectId();
const now = new Date();

const QUERIES: HotQuery[] = [
  { name: "product by slug", collection: "products", filter: { slug: "shield-boxer-brief" }, limit: 1 },
  {
    name: "catalog list (popular)",
    collection: "products",
    filter: { active: true },
    sort: { popularity: 1 },
    accepted: "a handful of products, served from the Redis cache",
  },
  {
    name: "catalog list (by inseam)",
    collection: "products",
    filter: { active: true, inseam: 5 },
    sort: { popularity: 1 },
    accepted: "a handful of products, served from the Redis cache",
  },
  {
    name: "variants by sku",
    collection: "products",
    filter: { "variants.sku": { $in: ["SBB-5-BLK-M", "SBB-5-NVY-L"] } },
  },
  {
    name: "inventory by sku $in",
    collection: "inventory",
    filter: { sku: { $in: ["SBB-5-BLK-M", "SBB-5-NVY-L", "STR-3-GRA-S"] } },
  },
  { name: "cart by user", collection: "carts", filter: { userId: anyId }, limit: 1 },
  {
    name: "wishlist by user",
    collection: "wishlist_items",
    filter: { userId: anyId },
    sort: { addedAt: -1 },
  },
  {
    name: "restock watchers",
    collection: "wishlist_items",
    filter: { sku: "SBB-5-BLK-M", notifyOnRestock: true },
  },
  {
    name: "orders by user (history)",
    collection: "orders",
    filter: { userId: anyId, status: { $in: ["paid", "processing", "shipped", "delivered"] } },
    sort: { placedAt: -1, createdAt: -1 },
    limit: 10,
  },
  {
    name: "order by razorpayOrderId",
    collection: "orders",
    filter: { "payment.razorpayOrderId": "order_x" },
    limit: 1,
  },
  { name: "order by AWB", collection: "orders", filter: { "shipment.awb": "MOCKAWB1" }, limit: 1 },
  {
    name: "payment by razorpayOrderId",
    collection: "payments",
    filter: { razorpayOrderId: "order_x" },
    limit: 1,
  },
  {
    name: "refill boxes due to lock",
    collection: "refill_boxes",
    filter: { status: "scheduled", locksAt: { $lte: now } },
  },
  {
    name: "refill boxes due to charge",
    collection: "refill_boxes",
    filter: {
      status: "locked",
      scheduledFor: { $lte: now },
      $or: [{ nextChargeAt: { $exists: false } }, { nextChargeAt: { $lte: now } }],
    },
  },
  {
    name: "refill next box of plan",
    collection: "refill_boxes",
    filter: { planId: anyId, status: { $in: ["scheduled", "locked"] } },
    limit: 1,
  },
  { name: "refill plan by user", collection: "refill_plans", filter: { userId: anyId }, limit: 1 },
  {
    name: "reviews list per product",
    collection: "reviews",
    filter: { productId: anyId, status: "approved" },
    sort: { createdAt: -1 },
    limit: 10,
  },
  {
    name: "top reviews",
    collection: "reviews",
    filter: { status: "approved", body: { $ne: "" } },
    sort: { rating: -1, createdAt: -1 },
    limit: 6,
  },
  {
    name: "search products $text",
    collection: "products",
    filter: { $text: { $search: "boxer" }, active: true },
  },
  {
    name: "search tips $text",
    collection: "tips",
    filter: { $text: { $search: "pocket" }, published: true },
  },
  {
    name: "outbox claim",
    collection: "outbox_events",
    filter: { status: { $in: ["pending", "processing"] }, availableAt: { $lte: now } },
    sort: { availableAt: 1 },
    limit: 1,
  },
  {
    name: "reservations expiry",
    collection: "stock_reservations",
    filter: { status: "active", expiresAt: { $lte: now } },
    sort: { expiresAt: 1 },
    limit: 100,
  },
  { name: "refresh token lookup", collection: "refresh_tokens", filter: { tokenHash: "x" }, limit: 1 },
];

/** Stages anywhere in the winning plan. */
function stages(plan: Plan | undefined, out: Plan[] = []): Plan[] {
  if (!plan) return out;
  out.push(plan);
  stages(plan.inputStage, out);
  for (const p of plan.inputStages ?? []) stages(p, out);
  return out;
}

async function main() {
  loadDotenv();
  const url = process.env.MONGO_URL;
  if (!url) throw new Error("MONGO_URL is not set");
  const strict = process.argv.includes("--strict");
  await mongoose.connect(url);
  const db = mongoose.connection.db!;
  let warnings = 0;
  try {
    for (const q of QUERIES) {
      const coll = db.collection(q.collection);
      const total = await coll.estimatedDocumentCount();
      let cursor = coll.find(q.filter, { projection: q.projection });
      if (q.sort) cursor = cursor.sort(q.sort as never);
      if (q.limit) cursor = cursor.limit(q.limit);
      let ex: { queryPlanner: { winningPlan: Plan }; executionStats: Record<string, number> };
      try {
        ex = (await cursor.explain("executionStats")) as unknown as typeof ex;
      } catch (err) {
        console.warn(`✗ ${q.name.padEnd(30)} ${(err as Error).message}`);
        warnings++;
        continue;
      }
      const winning = ex.queryPlanner.winningPlan;
      const all = stages((winning.queryPlan as Plan | undefined) ?? winning);
      const names = all.map((s) => s.stage);
      const indexes = all.map((s) => s.indexName).filter(Boolean);
      const {
        totalDocsExamined: docs = 0,
        totalKeysExamined: keys = 0,
        nReturned = 0,
        executionTimeMillis: ms = 0,
      } = ex.executionStats;
      const issues: string[] = [];
      if (names.includes("COLLSCAN")) issues.push("COLLSCAN");
      if (names.includes("SORT")) issues.push("in-memory SORT");
      if (docs > 100 && docs > 10 * Math.max(1, nReturned)) issues.push(`examined ${docs} for ${nReturned}`);
      const counted = issues.length > 0 && !q.accepted;
      warnings += counted ? 1 : 0;
      console.warn(
        `${counted ? "⚠" : issues.length ? "~" : "✓"} ${q.name.padEnd(30)} ${String(indexes[0] ?? "-").padEnd(36)} keys ${keys} docs ${docs} → ${nReturned} (${ms} ms, ${total} in ${q.collection})${issues.length ? `  ${issues.join(", ")}` : ""}${issues.length && q.accepted ? ` (accepted: ${q.accepted})` : ""}`,
      );
    }
  } finally {
    await mongoose.disconnect();
  }
  console.warn(warnings ? `\n${warnings} query(s) need attention.` : "\nAll hot queries use an index.");
  if (strict && warnings) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
