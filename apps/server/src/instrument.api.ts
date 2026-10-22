import { loadDotenv } from "./config/load-dotenv";
import { initSentry } from "./infra/observability/sentry";

// Imported first by main.api.ts so Sentry can hook in before http/express load.
// Does nothing without SENTRY_DSN.
loadDotenv();
initSentry("api");
