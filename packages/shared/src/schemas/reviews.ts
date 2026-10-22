import { z } from "zod";
import { ColorIdSchema } from "./catalog";
import { InseamSchema, SizeSchema } from "./users";

export const ReviewFitSchema = z.enum(["small", "true", "large"]);
export type ReviewFit = z.infer<typeof ReviewFitSchema>;
export const ReviewStatusSchema = z.enum(["pending", "approved", "rejected"]);

export const REVIEWS_PAGE_SIZE = 10;
export const MAX_REVIEW_PHOTOS = 3;

/** POST /reviews. One review per customer per product: posting again replaces it (back to pending). */
export const ReviewInputSchema = z.object({
  /** Product slug, e.g. `shield-boxer-brief`. */
  product: z.string().min(1),
  rating: z.number().int().min(1, "Choose a rating").max(5),
  title: z.string().trim().min(2, "Add a title").max(80),
  body: z.string().trim().min(20, "Tell us a bit more (20+ characters)").max(2000),
  bought: z.object({ size: SizeSchema, inseam: InseamSchema, color: ColorIdSchema }),
  fit: ReviewFitSchema,
  /** Keys from POST /uploads/presign (kind `review_photo`), max 3. */
  photoKeys: z.array(z.string().max(300)).max(MAX_REVIEW_PHOTOS).default([]),
  /** Shown next to the name; defaults to the city of the default address. */
  city: z.string().trim().max(60).optional(),
});
export type ReviewInput = z.input<typeof ReviewInputSchema>;

export const ReviewSortSchema = z.enum(["recent", "helpful", "highest", "lowest"]);

export const ReviewListQuerySchema = z.object({
  product: z.string().optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  size: SizeSchema.optional(),
  inseam: z.coerce.number().pipe(InseamSchema).optional(),
  photos: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  sort: ReviewSortSchema.default("recent"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const ReviewViewSchema = z.object({
  id: z.string(),
  productId: z.string(),
  slug: z.string(),
  productName: z.string(),
  rating: z.number().int(),
  title: z.string(),
  body: z.string(),
  fit: ReviewFitSchema,
  bought: z.object({ size: z.string(), inseam: z.number(), color: z.string(), colorName: z.string() }),
  photos: z.array(z.object({ url: z.string(), width: z.number(), height: z.number() })),
  /** "Marcus K." · "Hyderabad". */
  author: z.object({ displayName: z.string(), city: z.string() }),
  verified: z.boolean(),
  helpfulCount: z.number().int(),
  status: ReviewStatusSchema,
  createdAt: z.string(),
});
export type ReviewView = z.infer<typeof ReviewViewSchema>;

export const ReviewSummarySchema = z.object({
  avg: z.number(),
  count: z.number().int(),
  histogram: z.object({ 1: z.number(), 2: z.number(), 3: z.number(), 4: z.number(), 5: z.number() }),
  trueToSizePct: z.number().nullable(),
});
export type ReviewSummary = z.infer<typeof ReviewSummarySchema>;

export const ReviewReportSchema = z.object({
  reason: z.enum(["spam", "offensive", "not_relevant", "other"]).default("other"),
});
