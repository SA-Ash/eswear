import type { Model } from "mongoose";
import {
  accessorySku,
  briefSku,
  type CatalogRange,
  COLOR_IDS,
  type ColorId,
  INSEAMS,
  type Inseam,
  LAUNCH_RANGE,
  SIZES,
} from "@eswear/shared";
import type { CatalogCache } from "./catalog-cache.service";
import type { InventoryItem } from "./inventory.schema";
import type { Product, ProductRecord } from "./product.schema";
import type { SaleEvent } from "./sale-event.schema";

// Seed data matching the storefront (apps/web/src/lib/catalog.ts). Product
// claims (fabric, lab figures) are placeholders until decisions.md §6 is settled.

const COLORS: Record<ColorId, { name: string; hex: string; photo?: string }> = {
  black: { name: "Black", hex: "#1c1c1c", photo: "/products/black.jpg" },
  graphite: { name: "Graphite", hex: "#4b4b4d", photo: "/products/graphite.jpg" },
  navy: { name: "Navy", hex: "#1f2b4d", photo: "/products/navy.jpg" },
  sand: { name: "Sand", hex: "#d4c8b4" },
};

const STYLES: Record<Inseam, { slug: string; name: string; description: string; popularity: number }> = {
  3: {
    slug: "shield-trunk",
    name: "Shield Trunk",
    popularity: 1,
    description:
      "Pima cotton outer, a silver-woven shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband. Our shortest cut.",
  },
  5: {
    slug: "shield-boxer-brief",
    name: "Shield Boxer Brief",
    popularity: 2,
    description:
      "Pima cotton outer, a silver-woven shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband.",
  },
  7: {
    slug: "shield-long-brief",
    name: "Shield Long Brief",
    popularity: 3,
    description:
      "Pima cotton outer, a silver-woven shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband. Extra leg for zero ride-up.",
  },
};

const ACCORDIONS = [
  {
    title: "How the shielding works",
    body: "A silver-plated polyamide panel sits between two layers of Pima cotton across the pouch and front pocket line. Silver is highly conductive, so the panel reflects radio-frequency energy from your phone away from the body — about 99% attenuation from 600 MHz to 6 GHz in independent lab tests.",
  },
  {
    title: "Fabric & care",
    body: "Outer: 94% Pima cotton, 6% elastane. Shield panel: silver-plated polyamide. Machine wash cold in the mesh wash bag, tumble dry low. No bleach or fabric softener — they coat the silver. Shielding is tested to 100+ washes.",
  },
  {
    title: "Fit & sizing",
    body: 'True to size with a close, non-compressive fit. If you\'re between sizes, size up. S 28–30", M 31–33", L 34–36", XL 37–39", XXL 40–42" waist.',
  },
  {
    title: "Shipping & 60-night trial",
    body: "Free standard delivery on orders over ₹999, ₹79 otherwise. Wear them for up to 60 nights — if they're not your favorite pair, send them back worn for a full refund.",
  },
];

export const WASH_BAG_SKU = accessorySku("WASHBAG");
export const BRIEF_MRP_PAISE = 149_900;
export const WASH_BAG_MRP_PAISE = 19_900;
const DEFAULT_STOCK = 100;

/** Starting stock that differs from the default (matches the storefront's demo states). */
const STARTING_STOCK: Record<string, number> = {
  [briefSku(5, "sand", "XXL")]: 0,
  [briefSku(5, "black", "XXL")]: 0,
  [briefSku(7, "black", "L")]: 9,
  [WASH_BAG_SKU]: 500,
};

/**
 * The whole range, with only `range` active (on sale). Styles, colours and
 * sizes outside it stay in the catalog, inactive, so they can come back.
 */
export function seedProducts(
  range: CatalogRange = LAUNCH_RANGE,
): Omit<Product, "createdAt" | "updatedAt" | "rating">[] {
  const colors = COLOR_IDS.filter((c) => range.colors.includes(c));
  const briefs = INSEAMS.map((inseam) => {
    const style = STYLES[inseam];
    return {
      slug: style.slug,
      name: style.name,
      kind: "brief" as const,
      inseam,
      description: style.description,
      accordions: ACCORDIONS,
      images: [
        ...colors
          .filter((c) => COLORS[c].photo)
          .map((c, i) => ({
            key: COLORS[c].photo!,
            alt: `${style.name} in ${COLORS[c].name}, front, on model`,
            color: c,
            order: i,
          })),
        { key: "/products/packaging.jpg", alt: `${style.name} in the box`, order: 10 },
      ],
      mrpPaise: BRIEF_MRP_PAISE,
      hsn: "6107",
      colors: colors.map((id) => ({ id, name: COLORS[id].name, hex: COLORS[id].hex })),
      variants: COLOR_IDS.flatMap((color) =>
        SIZES.map((size) => ({
          sku: briefSku(inseam, color, size),
          color,
          inseam,
          size,
          active: range.colors.includes(color) && range.sizes.includes(size),
        })),
      ),
      popularity: style.popularity,
      keywords: `boxer brief underwear ${inseam} inch ${inseam}" inseam ${colors.map((c) => COLORS[c].name).join(" ")} rf shield`,
      sellsInPacks: true,
      active: range.inseams.includes(inseam),
    };
  });
  const washBag = {
    slug: "wash-bag",
    name: "Wash bag",
    kind: "accessory" as const,
    description: "Mesh, protects the shield panel in the machine.",
    accordions: [],
    images: [],
    mrpPaise: WASH_BAG_MRP_PAISE,
    // Confirm with the CA (decisions.md §2).
    hsn: "6307",
    colors: [{ id: "white", name: "White", hex: "#f2f0eb" }],
    variants: [{ sku: WASH_BAG_SKU, color: "white", inseam: null, size: "OS", active: true }],
    popularity: 50,
    keywords: "wash bag laundry mesh accessory care",
    sellsInPacks: false,
    active: range.accessories,
  };
  return [...briefs, washBag];
}

/**
 * Idempotent: upserts products by slug, creates inventory rows only for new
 * SKUs (never overwrites stock), and creates the launch sale once.
 */
export async function seedCatalog(deps: {
  products: Model<Product>;
  inventory: Model<InventoryItem>;
  sales: Model<SaleEvent>;
  cache: CatalogCache;
  saleDays?: number;
  /** What's on sale; the default is the launch range. */
  range?: CatalogRange;
}): Promise<{ products: number; newSkus: number; saleCreated: boolean }> {
  let newSkus = 0;
  const ids: ProductRecord[] = [];
  for (const p of seedProducts(deps.range)) {
    const doc = await deps.products
      .findOneAndUpdate(
        { slug: p.slug },
        { $set: p },
        { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
      )
      .lean<ProductRecord>();
    ids.push(doc!);
    for (const v of p.variants) {
      const qty = STARTING_STOCK[v.sku] ?? DEFAULT_STOCK;
      const r = await deps.inventory.updateOne(
        { sku: v.sku },
        {
          $setOnInsert: {
            sku: v.sku,
            productId: doc!._id,
            onHand: qty,
            available: qty,
            reserved: 0,
            committedRefill: 0,
            lowStockThreshold: 10,
          },
        },
        { upsert: true },
      );
      newSkus += r.upsertedCount;
    }
  }
  let saleCreated = false;
  if (!(await deps.sales.exists({ name: "Launch sale" }))) {
    const now = new Date();
    // 40% off every brief, not accessories (decisions.md §1.1).
    await deps.sales.create({
      name: "Launch sale",
      percentOff: 40,
      productIds: ids.filter((p) => p.kind === "brief").map((p) => p._id),
      startsAt: now,
      endsAt: new Date(now.getTime() + (deps.saleDays ?? 30) * 24 * 3600 * 1000),
      active: true,
    });
    saleCreated = true;
  }
  await deps.cache.invalidate();
  return { products: ids.length, newSkus, saleCreated };
}
