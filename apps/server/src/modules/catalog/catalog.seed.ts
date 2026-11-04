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

/** The colour palette (admin "Products" offers these for new variants). */
export const COLORS: Record<ColorId, { name: string; hex: string; photo?: string }> = {
  black: { name: "Black", hex: "#1c1c1c", photo: "/products/black.jpg" },
  graphite: { name: "Graphite", hex: "#4b4b4d", photo: "/products/graphite.jpg" },
  navy: { name: "Navy", hex: "#1f2b4d", photo: "/products/navy.jpg" },
  sand: { name: "Sand", hex: "#d4c8b4" },
};

const STYLES: Record<Inseam, { slug: string; name: string; description: string; popularity: number }> = {
  3: {
    slug: "shield-trunk",
    name: "Shielded Trunk",
    popularity: 1,
    description:
      "Soft modal outer, a knitted stainless steel shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband. Our shortest cut.",
  },
  5: {
    slug: "shield-boxer-brief",
    name: "Shielded Boxer Brief",
    popularity: 2,
    description:
      "Soft modal outer, a knitted stainless steel shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband.",
  },
  7: {
    slug: "shield-long-brief",
    name: "Shielded Long Brief",
    popularity: 3,
    description:
      "Soft modal outer, a knitted stainless steel shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband. Extra leg for zero ride-up.",
  },
};

const ACCORDIONS = [
  {
    title: "How the shielding works",
    body: "A knitted stainless steel panel sits between two layers of soft modal across the pouch and front pocket line. Stainless steel is conductive, so the panel reflects radio-frequency energy from your phone away from the body — about 99% attenuation from 600 MHz to 6 GHz in independent lab tests.",
  },
  {
    title: "Fabric & care",
    body: "Outer: 90% modal, 10% elastane. Shielded panel: knitted stainless steel mesh. Machine wash cold in the mesh wash bag, tumble dry low. No bleach or fabric softener — they coat the steel fibres. Shielding is tested to 100+ washes.",
  },
  {
    title: "Fit & sizing",
    body: 'True to size with a close, non-compressive fit. If you\'re between sizes, size up. S 28–30", M 31–33", L 34–36", XL 37–39", XXL 40–42" waist.',
  },
  {
    title: "Shipping & returns",
    body: "Free delivery on every order across India. For hygiene reasons we can't take back or exchange underwear once it's delivered. If your order arrives damaged, write to us within 48 hours of delivery with photos and we'll replace it.",
  },
];

export const WASH_BAG_SKU = accessorySku("WASHBAG");
/** MRP per pair (₹1,299). Sale, pack and plan prices are all derived from it. */
export const BRIEF_MRP_PAISE = 129_900;

/** The launch sale on every brief: ₹1,299 → ₹899 (₹400 off a pair; badge "31% OFF"). */
export const LAUNCH_SALE: { percentOff: number; amountOffPaise?: number } = {
  percentOff: 31,
  amountOffPaise: 40_000,
};
export const WASH_BAG_MRP_PAISE = 19_900;
const DEFAULT_STOCK = 100;

/** Starting stock that differs from the default (matches the storefront's demo states). */
const STARTING_STOCK: Record<string, number> = {
  [WASH_BAG_SKU]: 500,
};

/** Test fixture: sold-out and low-stock variants, so those states have something to show. */
export const DEMO_STOCK_STATES: Record<string, number> = {
  [briefSku(5, "sand", "XXL")]: 0,
  [briefSku(5, "black", "XXL")]: 0,
  [briefSku(7, "black", "L")]: 9,
};

/**
 * The whole range, with only `range` active (on sale). Styles, colours and
 * sizes outside it stay in the catalog, inactive, so they can come back.
 */
export function seedProducts(
  range: CatalogRange = LAUNCH_RANGE,
  briefMrpPaise: number = BRIEF_MRP_PAISE,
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
      mrpPaise: briefMrpPaise,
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
      keywords: `boxer brief underwear ${inseam} inch ${inseam}" inseam ${colors.map((c) => COLORS[c].name).join(" ")} rf shield shielded`,
      sellsInPacks: true,
      active: range.inseams.includes(inseam),
    };
  });
  const washBag = {
    slug: "wash-bag",
    name: "Wash bag",
    kind: "accessory" as const,
    description: "Mesh, protects the shielded panel in the machine.",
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
  /** MRP per pair; the default is BRIEF_MRP_PAISE. */
  briefMrpPaise?: number;
  /** Starting stock for new SKUs that differs from the default (tests: DEMO_STOCK_STATES). */
  stockOverrides?: Record<string, number>;
  /** The launch sale's discount; the default is LAUNCH_SALE. */
  launchSale?: { percentOff: number; amountOffPaise?: number };
  /**
   * Leave products that already exist as they are (only add missing ones).
   * The production seed uses this: products are edited in the admin portal.
   */
  keepExisting?: boolean;
}): Promise<{ products: number; newSkus: number; saleCreated: boolean }> {
  let newSkus = 0;
  const ids: ProductRecord[] = [];
  for (const p of seedProducts(deps.range, deps.briefMrpPaise)) {
    const doc = await deps.products
      .findOneAndUpdate({ slug: p.slug }, deps.keepExisting ? { $setOnInsert: p } : { $set: p }, {
        upsert: true,
        returnDocument: "after",
        setDefaultsOnInsert: true,
      })
      .lean<ProductRecord>();
    ids.push(doc!);
    for (const v of p.variants) {
      const qty = deps.stockOverrides?.[v.sku] ?? STARTING_STOCK[v.sku] ?? DEFAULT_STOCK;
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
  const sale = deps.launchSale ?? LAUNCH_SALE;
  const discount = sale.amountOffPaise
    ? { $set: { percentOff: sale.percentOff, amountOffPaise: sale.amountOffPaise } }
    : { $set: { percentOff: sale.percentOff }, $unset: { amountOffPaise: 1 } };
  if (!(await deps.sales.exists({ name: "Launch sale" }))) {
    const now = new Date();
    // Every brief, not accessories (decisions.md §1.1).
    await deps.sales.create({
      name: "Launch sale",
      percentOff: sale.percentOff,
      ...(sale.amountOffPaise ? { amountOffPaise: sale.amountOffPaise } : {}),
      productIds: ids.filter((p) => p.kind === "brief").map((p) => p._id),
      startsAt: now,
      endsAt: new Date(now.getTime() + (deps.saleDays ?? 30) * 24 * 3600 * 1000),
      active: true,
    });
    saleCreated = true;
  } else {
    // Re-seeding keeps the sale's dates and applies the current discount.
    await deps.sales.updateOne({ name: "Launch sale" }, discount);
  }
  await deps.cache.invalidate();
  return { products: ids.length, newSkus, saleCreated };
}
