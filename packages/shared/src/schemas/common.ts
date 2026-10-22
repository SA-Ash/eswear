import { z } from "zod";

/** 24-char hex Mongo ObjectId as a string. */
export const ObjectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

/** `GET /health` and `GET /ready` response. */
export const HealthSchema = z.object({
  status: z.enum(["ok", "error"]),
  checks: z.record(z.string(), z.enum(["up", "down"])).optional(),
});
export type Health = z.infer<typeof HealthSchema>;
