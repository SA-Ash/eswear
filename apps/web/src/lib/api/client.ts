import axios, { AxiosError, type AxiosRequestConfig } from "axios";
import type { ApiError as ApiErrorBody } from "@eswear/shared";

// The browser always calls the NestJS API same-origin through the Next.js
// rewrite (/api/* → API_ORIGIN), so the httpOnly session cookies stay
// first-party and no CORS is involved.
export const api = axios.create({
  baseURL: "/api/v1",
  withCredentials: true,
  timeout: 15_000,
  headers: { "Content-Type": "application/json" },
});

/** Every failed API call rejects with this (server errors, network errors, timeouts). */
export class ApiError extends Error {
  constructor(
    /** Server error code (`INVALID_CREDENTIALS`, `OTP_INVALID`, …) or `NETWORK`. */
    readonly code: string,
    message: string,
    readonly status = 0,
    /** Field → message, for showing errors next to inputs. */
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof AxiosError) {
    const body = err.response?.data as Partial<ApiErrorBody> | undefined;
    if (err.response && body?.code) {
      return new ApiError(body.code, body.message ?? "Something went wrong", err.response.status, body.fields);
    }
    if (err.response) {
      return new ApiError("HTTP_ERROR", "Something went wrong. Please try again.", err.response.status);
    }
    return new ApiError("NETWORK", "Can't reach SWEAR right now. Check your connection and try again.");
  }
  return new ApiError("UNKNOWN", "Something went wrong. Please try again.");
}

/** A message to show the user for any error (API or e.g. the Google pop-up). */
export function errorMessage(err: unknown): string {
  if (err instanceof Error && !(err instanceof AxiosError) && !(err instanceof ApiError)) return err.message;
  return toApiError(err).message;
}

/* ---------- Session refresh ---------- */

// Access cookies last 15 minutes. When a request comes back 401, rotate the
// refresh cookie once (shared by every request that failed meanwhile) and
// retry; if that fails too, the session is over.

type RetryConfig = AxiosRequestConfig & { _retried?: boolean };

// Auth calls answer 401 for wrong credentials/codes: never refresh on those.
const NO_REFRESH = /^\/?auth\//;

let refreshing: Promise<boolean> | null = null;
let onSessionLost: () => void = () => {};

/** Called once a session can't be refreshed (the store marks the user signed out). */
export function setSessionLostHandler(handler: () => void) {
  onSessionLost = handler;
}

function refreshSession(): Promise<boolean> {
  refreshing ??= api
    .post("/auth/refresh", undefined, { _retried: true } as RetryConfig)
    .then(() => true)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

api.interceptors.response.use(undefined, async (err: unknown) => {
  if (err instanceof AxiosError && err.response?.status === 401 && err.config) {
    const config = err.config as RetryConfig;
    if (!config._retried && !NO_REFRESH.test(config.url ?? "")) {
      if (await refreshSession()) return api({ ...config, _retried: true } as RetryConfig);
      onSessionLost();
    }
  }
  throw toApiError(err);
});
