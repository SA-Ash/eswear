import { z } from "zod";
import { INSEAMS, InseamSchema, SIZES, SizeSchema, type Inseam, type Size } from "./users";

export const COLOR_IDS = ["black", "graphite", "navy", "sand"] as const;
export const ColorIdSchema = z.enum(COLOR_IDS);
export type ColorId = z.infer<typeof ColorIdSchema>;

/** Which part of the full range is on sale. Everything else stays in the catalog, inactive. */
export interface CatalogRange {
  inseams: readonly Inseam[];
  colors: readonly ColorId[];
  sizes: readonly Size[];
  /** The wash bag. */
  accessories: boolean;
}

/**
 * What SWEAR sells now: one product (the Shielded Boxer Brief, 5") in three
 * colours and five sizes (S–XXL). The other styles, Sand, XS and the wash bag
 * are kept for later: add them back here (and re-run `pnpm seed`).
 */
export const LAUNCH_RANGE: CatalogRange = {
  inseams: [5],
  colors: ["black", "graphite", "navy"],
  sizes: ["S", "M", "L", "XL", "XXL"],
  accessories: false,
};

/** Every style, colour and size (tests, and the range for later). */
export const FULL_RANGE: CatalogRange = {
  inseams: INSEAMS,
  colors: COLOR_IDS,
  sizes: SIZES,
  accessories: true,
};

/** SKU colour codes. */
export const COLOR_CODES: Record<ColorId, string> = {
  black: "BLK",
  graphite: "GRA",
  navy: "NVY",
  sand: "SND",
};

/** SKU style codes: Shielded Trunk 3", Shielded Boxer Brief 5", Shielded Long Brief 7", accessories. */
export const STYLE_CODES = { 3: "STR", 5: "SBB", 7: "SLB" } as const satisfies Record<Inseam, string>;

/** `{SBB|STR|SLB}-{inseam}-{COLOUR}-{SIZE}`, e.g. `SBB-5-BLK-M`. */
export function briefSku(inseam: Inseam, color: ColorId, size: Size): string {
  return `${STYLE_CODES[inseam]}-${inseam}-${COLOR_CODES[color]}-${size}`;
}

/** Accessories have no inseam/colour/size: `ACC-0-{CODE}-OS` (e.g. `ACC-0-WASHBAG-OS`). */
export const accessorySku = (code: string) => `ACC-0-${code}-OS`;

/** `{STYLE}-{inseam}-{COLOUR}-{SIZE}`; style codes are 2–5 letters (new products pick their own). */
export const SKU_PATTERN = /^[A-Z]{2,5}-\d-[A-Z]{2,10}-[A-Z0-9]{1,4}$/;
export const SkuSchema = z.string().regex(SKU_PATTERN, "Unknown SKU");

export const ProductKindSchema = z.enum(["brief", "accessory"]);
export type ProductKind = z.infer<typeof ProductKindSchema>;

export const PurchaseTypeSchema = z.enum(["single", "pack3", "refill"]);
export type PurchaseType = z.infer<typeof PurchaseTypeSchema>;

export const StockStateSchema = z.enum(["in_stock", "low", "out_of_stock"]);
export type StockState = z.infer<typeof StockStateSchema>;

/** "Only N left" is shown at or below this many. */
export const LOW_STOCK_THRESHOLD = 10;

export function stockState(available: number, lowThreshold = LOW_STOCK_THRESHOLD): StockState {
  if (available <= 0) return "out_of_stock";
  return available <= lowThreshold ? "low" : "in_stock";
}

export const ProductSortSchema = z.enum(["popular", "price_asc", "price_desc", "new"]);

export const ProductListQuerySchema = z.object({
  inseam: z.coerce.number().pipe(InseamSchema).optional(),
  color: ColorIdSchema.optional(),
  size: SizeSchema.optional(),
  /** `pack3` / `refill`: only products sold that way (briefs). */
  pack: PurchaseTypeSchema.optional(),
  kind: ProductKindSchema.optional(),
  sort: ProductSortSchema.default("popular"),
});
export type ProductListQuery = z.infer<typeof ProductListQuerySchema>;

export const SaleSchema = z.object({
  name: z.string(),
  percentOff: z.number(),
  startsAt: z.string(),
  endsAt: z.string(),
});
export type Sale = z.infer<typeof SaleSchema>;

export const RatingSummarySchema = z.object({
  avg: z.number(),
  count: z.number().int(),
  histogram: z.object({ 1: z.number(), 2: z.number(), 3: z.number(), 4: z.number(), 5: z.number() }),
  trueToSizePct: z.number().nullable(),
});

export const VariantSchema = z.object({
  sku: z.string(),
  color: z.string(),
  size: z.string(),
  inseam: z.number().nullable(),
  stock: StockStateSchema,
  /** Only when `stock` is `low` ("Only 9 left"). */
  left: z.number().int().nullable(),
  /** Only when out of stock and a date is known ("back Nov 6"), `YYYY-MM-DD`. */
  restockEta: z.string().nullable(),
});
export type Variant = z.infer<typeof VariantSchema>;

export const ProductImageSchema = z.object({
  url: z.string(),
  alt: z.string(),
  color: z.string().nullable(),
});

export const ProductSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  kind: ProductKindSchema,
  inseam: z.number().nullable(),
  mrpPaise: z.number().int(),
  colors: z.array(z.object({ id: z.string(), name: z.string(), hex: z.string() })),
  sizes: z.array(z.string()),
  images: z.array(ProductImageSchema),
  /** Active sale right now (with `endsAt` for the countdown), or null. */
  sale: SaleSchema.nullable(),
  rating: RatingSummarySchema,
  /** False when every variant is out of stock. */
  inStock: z.boolean(),
});
export type ProductSummary = z.infer<typeof ProductSummarySchema>;

export const ProductDetailSchema = ProductSummarySchema.extend({
  description: z.string(),
  accordions: z.array(z.object({ title: z.string(), body: z.string() })),
  variants: z.array(VariantSchema),
});
export type ProductDetail = z.infer<typeof ProductDetailSchema>;

export const ProductListSchema = z.object({ items: z.array(ProductSummarySchema) });

export { INSEAMS, SIZES };
