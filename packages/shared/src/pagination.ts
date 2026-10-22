import { z } from "zod";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** Query params for every paginated list endpoint (`?page=1&pageSize=20`). */
export const PageQuerySchema = z.object({
  /** Capped so a huge `skip` can't be used to load the database. */
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});
export type PageQuery = z.infer<typeof PageQuerySchema>;

/** Response shape for every paginated list endpoint. */
export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

/** Zod schema for a `Page<T>` response, for OpenAPI and client validation. */
export const pageSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    items: z.array(item),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
  });

/** `skip`/`limit` for a Mongo query from a page query. */
export function toSkipLimit({ page, pageSize }: PageQuery): { skip: number; limit: number } {
  return { skip: (page - 1) * pageSize, limit: pageSize };
}
