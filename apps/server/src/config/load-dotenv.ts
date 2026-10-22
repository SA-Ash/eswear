import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "dotenv";

/** Walks up from `start` to the monorepo root (the folder with pnpm-workspace.yaml). */
export function findRepoRoot(start: string = __dirname): string | undefined {
  for (let dir = start; dir !== dirname(dir); dir = dirname(dir)) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
  }
  return undefined;
}

/**
 * Loads the repo-root `.env` (then `apps/server/.env` if present) for local
 * runs, from src (tests) or dist (built). Real environments inject env vars
 * directly; variables already set always win.
 */
export function loadDotenv(): void {
  const root = findRepoRoot(__dirname);
  if (!root) return;
  for (const file of [join(root, ".env"), join(root, "apps/server/.env")]) {
    if (existsSync(file)) config({ path: file, quiet: true });
  }
}
