// migrate-mongo config: `pnpm migrate` (up), `pnpm --filter @eswear/server migrate:status`.
// Migrations must be safe to run twice (createIndex is idempotent).
const path = require("node:path");
const fs = require("node:fs");

for (const file of [path.resolve(__dirname, "../../.env"), path.resolve(__dirname, ".env")]) {
  if (fs.existsSync(file)) require("dotenv").config({ path: file, quiet: true });
}

const url = process.env.MONGO_URL;
if (!url) throw new Error("MONGO_URL is not set (see .env.example)");
const databaseName = new URL(url).pathname.replace(/^\//, "");
if (!databaseName) throw new Error("MONGO_URL must include a database name");

module.exports = {
  mongodb: { url, databaseName, options: {} },
  migrationsDir: path.join(__dirname, "migrations"),
  changelogCollectionName: "migrations_changelog",
  lockCollectionName: "migrations_lock",
  lockTtl: 300,
  migrationFileExtension: ".js",
  useFileHash: false,
  moduleSystem: "commonjs",
};
