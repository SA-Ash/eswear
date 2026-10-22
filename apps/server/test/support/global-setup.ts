import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";
import IORedis from "ioredis";
import { MongoMemoryReplSet } from "mongodb-memory-server";

declare global {
  var __E2E_MONGO__: MongoMemoryReplSet | undefined;
  var __E2E_REDIS__: ChildProcess | undefined;
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });

async function waitForRedis(url: string) {
  const client = new IORedis(url, { lazyConnect: true, maxRetriesPerRequest: 0, retryStrategy: () => null });
  client.on("error", () => {}); // expected while redis-server is still starting
  for (let i = 0; i < 50; i++) {
    try {
      await client.connect();
      await client.ping();
      client.disconnect();
      return;
    } catch {
      client.disconnect();
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`Redis at ${url} did not start`);
}

/**
 * Starts a single-node MongoDB replica set (transactions need one) and a
 * throwaway Redis. Set TEST_REDIS_URL to use an existing Redis instead
 * (e.g. a CI service container).
 */
export default async function globalSetup() {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  globalThis.__E2E_MONGO__ = mongo;
  process.env.E2E_MONGO_URI = mongo.getUri();

  if (process.env.TEST_REDIS_URL) {
    process.env.E2E_REDIS_URL = process.env.TEST_REDIS_URL;
  } else {
    const port = await freePort();
    const redis = spawn("redis-server", ["--port", String(port), "--save", "", "--appendonly", "no"], {
      stdio: "ignore",
    });
    redis.on("error", (err) => {
      throw new Error(`Could not start redis-server (install it or set TEST_REDIS_URL): ${err.message}`);
    });
    globalThis.__E2E_REDIS__ = redis;
    process.env.E2E_REDIS_URL = `redis://127.0.0.1:${port}`;
  }
  await waitForRedis(process.env.E2E_REDIS_URL);
}
