import createFetchClient from "openapi-fetch";
import type { paths } from "./schema";

export type { paths, components } from "./schema";

/**
 * Typed client for the NestJS API. In the browser use the default base URL
 * (`/api`, rewritten by Next.js to the API); on the server pass the API origin.
 *
 *   const api = createApiClient();
 *   const { data, error } = await api.GET("/v1/...");
 */
export function createApiClient(options: { baseUrl?: string; headers?: HeadersInit } = {}) {
  return createFetchClient<paths>({
    baseUrl: options.baseUrl ?? "/api",
    headers: options.headers,
    credentials: "include",
  });
}

export type ApiClient = ReturnType<typeof createApiClient>;
