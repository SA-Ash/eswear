/**
 * Review moderation until an admin portal exists.
 *
 *   pnpm --filter @eswear/server reviews:moderate                       # list pending
 *   pnpm --filter @eswear/server reviews:moderate -- --approve <id> [<id>…]
 *   pnpm --filter @eswear/server reviews:moderate -- --reject <id> --reason "spam"
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { ReviewsService } from "../src/modules/reviews/reviews.service";

function after(flag: string): string[] {
  const i = process.argv.indexOf(`--${flag}`);
  if (i < 0) return [];
  const out: string[] = [];
  for (const a of process.argv.slice(i + 1)) {
    if (a.startsWith("--")) break;
    out.push(a);
  }
  return out;
}

async function main() {
  loadDotenv();
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const reviews = app.get(ReviewsService);
    const approve = after("approve");
    const reject = after("reject");
    for (const id of approve) await reviews.approve(id);
    for (const id of reject)
      await reviews.reject(id, after("reason").join(" ") || "Doesn't follow the review guidelines");
    if (approve.length || reject.length) {
      console.warn(`Approved ${approve.length}, rejected ${reject.length}. Ratings update in the worker.`);
      return;
    }
    const pending = await reviews.pending();
    if (!pending.length) console.warn("No reviews waiting.");
    for (const r of pending) {
      console.warn(
        `${r._id.toString()}  ${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}  ${r.author.displayName}${r.verified ? " (verified)" : ""}\n  ${r.title}\n  ${r.body.slice(0, 200)}\n`,
      );
    }
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
