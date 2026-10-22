import { EnvSchema, type Env } from "./env.schema";

// Development/test only: fixed secrets so a fresh checkout runs. Production
// refuses to start without real ones (env.schema.ts).
const DEV_ACCESS_SECRET = "dev-only-access-secret-not-for-production-use-0001";
const DEV_SIGNUP_SECRET = "dev-only-signup-secret-not-for-production-use-0002";

export type AppConfig = Omit<Env, "JWT_ACCESS_SECRET" | "JWT_SIGNUP_SECRET"> & {
  JWT_ACCESS_SECRET: string;
  JWT_SIGNUP_SECRET: string;
  isProduction: boolean;
  isTest: boolean;
  openApiUi: boolean;
  /** Database name taken from MONGO_URL's path. */
  mongoDbName: string;
};

export const APP_CONFIG = Symbol("APP_CONFIG");

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n  - ${issues.join("\n  - ")}`);
    this.name = "ConfigError";
  }
}

/** Parses and validates env vars. Throws `ConfigError` listing every problem. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  // Treat empty strings as unset so `.env` lines like `FOO=` fall back to defaults.
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ""));
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`));
  }
  const cfg = parsed.data;
  const mongoDbName = new URL(cfg.MONGO_URL).pathname.replace(/^\//, "");
  if (!mongoDbName) {
    throw new ConfigError(["MONGO_URL: must include a database name, e.g. mongodb://host:27017/eswear"]);
  }
  return {
    ...cfg,
    JWT_ACCESS_SECRET: cfg.JWT_ACCESS_SECRET ?? DEV_ACCESS_SECRET,
    JWT_SIGNUP_SECRET: cfg.JWT_SIGNUP_SECRET ?? DEV_SIGNUP_SECRET,
    isProduction: cfg.NODE_ENV === "production",
    isTest: cfg.NODE_ENV === "test",
    openApiUi: cfg.OPENAPI_UI ?? cfg.NODE_ENV !== "production",
    mongoDbName,
  };
}
