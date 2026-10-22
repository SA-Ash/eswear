import { z } from "zod";
import { IndianMobileSchema } from "./addresses";

export const TipCategorySchema = z.enum(["at_work", "at_night", "on_the_move"]);
export type TipCategory = z.infer<typeof TipCategorySchema>;

export const TipSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  body: z.array(z.string()),
  category: TipCategorySchema,
  readMinutes: z.number().int(),
  featured: z.boolean(),
  /** Signed-in: saved to "My tips". */
  saved: z.boolean(),
});
export type Tip = z.infer<typeof TipSchema>;

export const TipQuerySchema = z.object({
  category: TipCategorySchema.optional(),
  saved: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const FaqSchema = z.object({
  id: z.string(),
  page: z.enum(["science", "general"]),
  question: z.string(),
  answer: z.string(),
});
export type Faq = z.infer<typeof FaqSchema>;
export const FaqQuerySchema = z.object({ page: z.enum(["science", "general"]).default("general") });

export const LabResultSchema = z.object({
  band: z.string(),
  frequencyLabel: z.string(),
  attenuationDb: z.number(),
  blockedPct: z.number(),
  condition: z.enum(["new", "after_100_washes"]),
});
export type LabResult = z.infer<typeof LabResultSchema>;

export const LabReportSchema = z.object({
  id: z.string(),
  title: z.string(),
  standard: z.string(),
  lab: z.string(),
  publishedAt: z.string(),
});
export type LabReport = z.infer<typeof LabReportSchema>;

/** POST /contact. `website` is a honeypot: humans leave it empty. */
export const ContactSchema = z.object({
  firstName: z.string().trim().min(1, "Required").max(60),
  lastName: z.string().trim().max(60).default(""),
  email: z.string().trim().email("Enter a valid email"),
  // Blank → undefined first, so a bad number keeps IndianMobileSchema's message.
  phone: z.preprocess((v) => (v === "" ? undefined : v), IndianMobileSchema.optional()),
  message: z.string().trim().min(10, "Tell us a bit more").max(4000),
  website: z.string().max(200).optional(),
});
export type ContactInput = z.input<typeof ContactSchema>;

export const NewsletterSchema = z.object({
  email: z.string().trim().email("Enter a valid email"),
  source: z.string().max(40).default("footer"),
});
export const NewsletterTokenSchema = z.object({ token: z.string().min(10).max(100) });

export const SearchQuerySchema = z.object({ q: z.string().trim().min(1).max(100) });
export const SearchResultSchema = z.object({
  q: z.string(),
  products: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      inseam: z.number().nullable(),
      colors: z.array(z.string()),
      href: z.string(),
    }),
  ),
  tips: z.array(z.object({ slug: z.string(), title: z.string(), summary: z.string() })),
  faqs: z.array(z.object({ id: z.string(), question: z.string(), answer: z.string(), page: z.string() })),
});
export type SearchResult = z.infer<typeof SearchResultSchema>;
