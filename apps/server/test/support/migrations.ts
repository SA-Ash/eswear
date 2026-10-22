import { readdirSync } from "node:fs";
import { join } from "node:path";
import { mongo } from "mongoose";

type MongoClient = InstanceType<typeof mongo.MongoClient>;

const MIGRATIONS_DIR = join(__dirname, "../../migrations");

/**
 * Applies every migration's `up()` to a fresh test database, in file order.
 * (Real environments use `pnpm migrate`, which also records a changelog.)
 */
export async function applyMigrations(mongoUrl: string): Promise<void> {
  const client = await mongo.MongoClient.connect(mongoUrl);
  try {
    const db = client.db();
    for (const file of readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".js"))
      .sort()) {
      const migration = (await import(join(MIGRATIONS_DIR, file))) as {
        up: (db: unknown, client: MongoClient) => Promise<void>;
      };
      await migration.up(db, client);
    }
  } finally {
    await client.close();
  }
}
