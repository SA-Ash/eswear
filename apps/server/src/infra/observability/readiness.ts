import type { Connection } from "mongoose";
import type { RedisService } from "../redis/redis.module";

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export type ReadinessChecks = { mongo: "up" | "down"; redis: "up" | "down" };

/** Mongo + Redis reachable within 2 s each: `/ready` and the worker's readiness monitor. */
export async function checkReadiness(
  mongo: Connection,
  redis: RedisService,
): Promise<{ ok: boolean; checks: ReadinessChecks }> {
  const [m, r] = await Promise.allSettled([
    withTimeout(mongo.db!.admin().ping(), 2000),
    withTimeout(redis.client.ping(), 2000),
  ]);
  const checks: ReadinessChecks = {
    mongo: m.status === "fulfilled" ? "up" : "down",
    redis: r.status === "fulfilled" ? "up" : "down",
  };
  return { ok: checks.mongo === "up" && checks.redis === "up", checks };
}
