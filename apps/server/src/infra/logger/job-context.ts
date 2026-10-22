import { AsyncLocalStorage } from "node:async_hooks";

/** The BullMQ job being processed, so worker log lines carry `queue`, `job` and `jobId`. */
export const jobContext = new AsyncLocalStorage<{ queue: string; job: string; jobId?: string }>();
