/**
 * Runs a Refill cron step now (the worker runs them daily, IST): for a box
 * stuck after an outage, or to test. Each step is idempotent.
 *
 *   pnpm --filter @eswear/server refill:run -- generate   # top up upcoming boxes (01:00)
 *   pnpm --filter @eswear/server refill:run -- lock       # lock boxes due in 3 days, set stock aside (02:00)
 *   pnpm --filter @eswear/server refill:run -- charge     # charge locked boxes due today, and retries (06:00)
 *   pnpm --filter @eswear/server refill:run -- remind     # reminders (09:00)
 *   pnpm --filter @eswear/server refill:run -- committed  # recompute stock set aside for locked boxes
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { RefillEngine } from "../src/modules/refill/refill.engine";

const STEPS = ["generate", "lock", "charge", "remind", "committed"] as const;

async function main() {
  loadDotenv();
  const step = process.argv.slice(2).find((a) => !a.startsWith("-") && a !== "--") as (typeof STEPS)[number];
  if (!STEPS.includes(step)) throw new Error(`Pass one of: ${STEPS.join(", ")}`);
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const engine = app.get(RefillEngine);
    const result =
      step === "generate"
        ? await engine.generate()
        : step === "lock"
          ? await engine.lock()
          : step === "charge"
            ? await engine.charge()
            : step === "remind"
              ? await engine.remind()
              : await engine.recomputeCommitted();
    console.warn(`refill ${step}: done${typeof result === "number" ? ` (${result} box(es))` : ""}`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
