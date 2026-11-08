// Storefront catalog. Products (names, descriptions, photos, colours, sizes,
// SKUs) come from the API: the store layout loads them on the server and
// <CatalogBoot> registers them here (registerProducts), so every lookup below
// returns what the admin portal set. The built-in data underneath is only the
// fallback (API unreachable, e.g. during a build) and still resolves old orders.
import { briefSku, LAUNCH_RANGE, type ColorId as SharedColorId, type Inseam as SharedInseam, type Size as SharedSize } from "@eswear/shared";

export type ColorId = "black" | "graphite" | "navy" | "sand";
export type Inseam = 3 | 5 | 7;
export type Size = "XS" | "S" | "M" | "L" | "XL" | "XXL";
export type Pack = "single" | "3-pack" | "refill";

// Prices are in INR, MRP per pair, inclusive of GST.
export const BASE_PRICE = 1299;

// Site-wide sale on every brief. Pack / plan discounts apply on top of the
// sale price ("40% OFF + 15% REFILL").
// Launch sale: ₹1,299 → ₹899 (₹400 off a pair, shown as 31%). Live prices come from the API.
export const SALE = { rate: 400 / 1299, percent: 31 };
export const SALE_PRICE = 899;
export const PACK_DISCOUNT: Record<Pack, number> = {
  single: 0,
  "3-pack": 0.1,
  refill: 0.15,
};

const ALL_COLORS: { id: ColorId; name: string; hex: string }[] = [
  { id: "black", name: "Black", hex: "#1c1c1c" },
  { id: "graphite", name: "Graphite", hex: "#4b4b4d" },
  { id: "navy", name: "Navy", hex: "#1f2b4d" },
  { id: "sand", name: "Sand", hex: "#d4c8b4" },
];

const ALL_SIZES: Size[] = ["XS", "S", "M", "L", "XL", "XXL"];
const ALL_INSEAMS: Inseam[] = [3, 5, 7];

/**
 * On sale now (colours / sizes across live products). Fallback: packages/shared
 * LAUNCH_RANGE. Updated in place by registerProducts.
 */
export const COLORS = ALL_COLORS.filter((c) => LAUNCH_RANGE.colors.includes(c.id));
export const SIZES = ALL_SIZES.filter((s) => LAUNCH_RANGE.sizes.includes(s));
export const INSEAMS = ALL_INSEAMS.filter((i) => LAUNCH_RANGE.inseams.includes(i));

export type Style = {
  slug: string;
  name: string;
  inseam: Inseam;
  description: string;
};

const ALL_STYLES: Style[] = [
  {
    slug: "shield-trunk",
    name: "Shielded Trunk",
    inseam: 3,
    description:
      "Soft modal outer, a knitted stainless steel shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband. Our shortest cut.",
  },
  {
    slug: "shield-boxer-brief",
    name: "Shielded Boxer Brief",
    inseam: 5,
    description:
      "Soft modal outer, a knitted stainless steel shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband.",
  },
  {
    slug: "shield-long-brief",
    name: "Shielded Long Brief",
    inseam: 7,
    description:
      "Soft modal outer, a knitted stainless steel shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband. Extra leg for zero ride-up.",
  },
];

/** Styles on sale (shop, product pages, review form). Updated in place by registerProducts. */
export const STYLES = ALL_STYLES.filter((s) => LAUNCH_RANGE.inseams.includes(s.inseam));

/* ---------- Live products (from the API) ---------- */

/** What the store layout loads per product (serializable; see lib/catalog-server.ts). */
export type LiveProduct = {
  slug: string;
  name: string;
  inseam: Inseam;
  description: string;
  accordions: { title: string; body: string }[];
  mrpPaise: number;
  colors: { id: ColorId; name: string; hex: string }[];
  sizes: Size[];
  images: { url: string; alt: string; color: string | null }[];
  /** `color/size` → SKU (style codes differ per product). */
  skus: Record<string, string>;
};

const LIVE = new Map<string, LiveProduct>();

/**
 * Puts the API's products in place of the built-in ones (idempotent, runs
 * during render on the server and the client with the same data).
 */
export function registerProducts(products: LiveProduct[]) {
  if (!products.length) return;
  const sig = products.map((p) => `${p.slug}:${p.name}:${p.images.length}:${Object.keys(p.skus).length}`).join("|");
  if (sig === lastSig) return;
  lastSig = sig;
  LIVE.clear();
  for (const p of products) LIVE.set(p.slug, p);
  STYLES.splice(0, STYLES.length, ...products.map(toStyle));
  const colorIds = new Set(products.flatMap((p) => p.colors.map((c) => c.id)));
  COLORS.splice(0, COLORS.length, ...ALL_COLORS.filter((c) => colorIds.has(c.id)));
  const sizes = new Set(products.flatMap((p) => p.sizes));
  SIZES.splice(0, SIZES.length, ...ALL_SIZES.filter((s) => sizes.has(s)));
  const inseams = new Set(products.map((p) => p.inseam));
  INSEAMS.splice(0, INSEAMS.length, ...ALL_INSEAMS.filter((i) => inseams.has(i)));
  POPULARITY.splice(
    0,
    POPULARITY.length,
    ...products.flatMap((p) => p.colors.map((c) => [p.slug, c.id] as [string, ColorId])),
  );
}
let lastSig = "";

const toStyle = (p: LiveProduct): Style => ({
  slug: p.slug,
  name: p.name,
  inseam: p.inseam,
  description: p.description,
});

/** The live product (photos, info sections, colours, SKUs), if the API knows it. */
export const liveProduct = (slug: string) => LIVE.get(slug);

/** A product's colours on sale (live), else every colour on sale. */
export const colorsFor = (slug: string) => {
  const p = LIVE.get(slug);
  return p ? ALL_COLORS.filter((c) => p.colors.some((x) => x.id === c.id)) : COLORS;
};

/** A 3-pack is one pair of each of these colours (the product's first three), all in one size. */
export const packColorsFor = (slug: string): ColorId[] =>
  colorsFor(slug)
    .slice(0, 3)
    .map((c) => c.id);

/** "Black, Graphite, Navy". */
export const packColorNames = (slug: string) =>
  packColorsFor(slug)
    .map((c) => getColor(c)!.name)
    .join(", ");

/** The SKU for a style / colour / size: the product's own when live, else the built-in scheme. */
export function skuFor(slug: string, color: ColorId, size: Size): string {
  const live = LIVE.get(slug)?.skus[`${color}/${size}`];
  if (live) return live;
  const inseam = (getStyle(slug)?.inseam ?? 5) as SharedInseam;
  return briefSku(inseam, color as SharedColorId, size as SharedSize);
}

// Lookups cover the whole range, so past orders and wishlists still show names.
export function getStyle(slug: string) {
  const live = LIVE.get(slug);
  return live ? toStyle(live) : ALL_STYLES.find((s) => s.slug === slug);
}

/** The built-in 3"/5"/7" family (the product page's inseam switch only links these). */
export const isFamilyStyle = (slug: string) => ALL_STYLES.some((s) => s.slug === slug);

/** True for a style that's on sale now. */
export const isLiveStyle = (slug: string) => STYLES.some((s) => s.slug === slug);

export function getStyleByInseam(inseam: Inseam) {
  return (
    STYLES.find((s) => s.inseam === inseam && isFamilyStyle(s.slug)) ?? ALL_STYLES.find((s) => s.inseam === inseam)!
  );
}

export function getColor(id: string) {
  return ALL_COLORS.find((c) => c.id === id);
}

type Stock = { status: "in" | "low" | "out"; left?: number; backOn?: string };

/** `2026-11-06` → "Nov 6" (restock dates, T19). */
export const shortDate = (isoDate: string) =>
  new Date(`${isoDate}T12:00:00+05:30`).toLocaleDateString("en-IN", { month: "short", day: "numeric", timeZone: "Asia/Kolkata" });

// Per-variant stock overrides; everything else is in stock.
const STOCK: Record<string, Stock> = {
  "shield-boxer-brief/sand/XXL": { status: "out", backOn: "Nov 6" },
  "shield-boxer-brief/black/XXL": { status: "out", backOn: "Nov 6" },
  "shield-long-brief/black/L": { status: "low", left: 9 },
};

export function getStock(slug: string, color: ColorId, size: Size): Stock {
  return STOCK[`${slug}/${color}/${size}`] ?? { status: "in" };
}

// Selling price for a pack: sale price per pair, then the pack/plan discount.
export function packPrice(pack: Pack, pairs = pack === "3-pack" ? 3 : 1) {
  return Math.round(SALE_PRICE * pairs * (1 - PACK_DISCOUNT[pack]));
}

// MRP for the same number of pairs, shown struck through.
export const mrpFor = (pairs: number) => BASE_PRICE * pairs;

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

// "₹4,021" — whole rupees with Indian digit grouping.
export function formatPrice(n: number) {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

export const WASH_BAG = {
  id: "wash-bag",
  title: "Wash bag",
  detail: "Mesh, protects the shielded panel in the machine",
  unitPrice: 199,
};

// Listing order for "Most popular" (only what's on sale is listed).
const ALL_POPULARITY: [string, ColorId][] = [
  ["shield-trunk", "black"],
  ["shield-trunk", "graphite"],
  ["shield-boxer-brief", "black"],
  ["shield-boxer-brief", "graphite"],
  ["shield-long-brief", "black"],
  ["shield-long-brief", "graphite"],
  ["shield-boxer-brief", "navy"],
  ["shield-trunk", "navy"],
  ["shield-long-brief", "navy"],
  ["shield-boxer-brief", "sand"],
  ["shield-trunk", "sand"],
  ["shield-long-brief", "sand"],
];
export const POPULARITY: [string, ColorId][] = ALL_POPULARITY.filter(
  ([slug, color]) => isLiveStyle(slug) && LAUNCH_RANGE.colors.includes(color),
);

/* ---------- Photos ---------- */

// Product shots live in /public/products. Colors without a shot fall back to
// the dashed placeholder until one is added here.
const COLOR_PHOTOS: Partial<Record<ColorId, string>> = {
  black: "/products/black.jpg",
  graphite: "/products/graphite.jpg",
  navy: "/products/navy.jpg",
};

/** Main photo for a colour: the product's own (live) when `slug` is given or any live product has one. */
export function photoFor(color: ColorId, slug?: string) {
  const products = slug ? [LIVE.get(slug)].filter(Boolean) : [...LIVE.values()];
  for (const p of products as LiveProduct[]) {
    const img = p.images.find((i) => i.color === color) ?? (slug ? p.images[0] : undefined);
    if (img) return img.url;
  }
  return COLOR_PHOTOS[color];
}

export type GalleryImage = { label: string; src?: string };

/** Product page gallery: the product's photos for this colour (plus untagged ones), else the built-in set. */
export function galleryFor(color: ColorId, slug?: string): GalleryImage[] {
  const live = slug ? LIVE.get(slug) : undefined;
  if (live?.images.length) {
    const forColor = live.images.filter((i) => !i.color || i.color === color);
    const list = forColor.length ? forColor : live.images;
    return list.map((i) => ({ label: i.alt, src: i.url }));
  }
  return [
    { label: "Front, on model", src: COLOR_PHOTOS[color] },
    { label: "In the box", src: "/products/packaging.jpg" },
    { label: "Shielded panel detail", src: "/photos/shielded-panel.jpg" },
  ];
}

/* ---------- Cart lines ---------- */

export type Discount = "refill" | "3-pack";

export type CartLine = {
  id: string;
  title: string;
  detail: string;
  note?: string;
  href?: string;
  unitPrice: number;
  // List price (MRP), shown struck through. unitPrice = mrp − saleOff − planOff.
  mrp?: number;
  saleOff?: number;
  planOff?: number;
  discount?: Discount;
  variant?: { slug: string; color: ColorId; size: Size };
};

// Cart line for a style/color/size. `pack` picks single, 3-pack (10% off) or
// Refill Plan (15% off, one pair or a 3-pack box). Ids are stable so the same
// variant stacks in the cart wherever it's added from.
export function cartLineFor(
  slug: string,
  color: ColorId,
  size: Size,
  pack: Pack,
  { refillPairs = 1 }: { refillPairs?: 1 | 3 } = {},
): CartLine {
  const style = getStyle(slug)!;
  const pairs = pack === "3-pack" ? 3 : pack === "refill" ? refillPairs : 1;
  const mrp = mrpFor(pairs);
  const sale = SALE_PRICE * pairs;
  const unitPrice = packPrice(pack, pairs);
  const base = {
    detail: `${getColor(color)!.name} · ${style.inseam}" · ${size}`,
    href: `/shop/${slug}?color=${color}`,
    mrp,
    saleOff: mrp - sale,
    planOff: sale - unitPrice,
    unitPrice,
    variant: { slug, color, size },
  };
  if (pack === "3-pack") {
    // One of each colour: `color` only picks which photo goes with the line.
    return {
      ...base,
      id: `${slug}-3pack/${size}`,
      title: `${style.name} · 3-pack`,
      detail: `${packColorNames(slug)} · ${style.inseam}" · ${size}`,
      href: `/shop/${slug}?pack=3-pack&size=${size}`,
      discount: "3-pack",
    };
  }
  if (pack === "refill") {
    return {
      ...base,
      id: pairs === 3 ? `${slug}-3pack/refill/${color}/${size}` : `${slug}/${color}/${size}/refill`,
      title: pairs === 3 ? `${style.name} · 3-pack` : style.name,
      note: "Refill Plan · every 4 months",
      discount: "refill",
    };
  }
  return { ...base, id: `${slug}/${color}/${size}/one-time`, title: style.name };
}

// Badge text for a cart line: "40% OFF", "40% OFF + 15% REFILL", "40% OFF + 10% 3-PACK".
export function discountBadge(line: Pick<CartLine, "saleOff" | "discount"> & { badge?: string | null }) {
  // Cart lines carry the server's badge; static lines fall back to the catalog constants.
  if (line.badge !== undefined) return line.badge;
  if (!line.saleOff) return null;
  const extra =
    line.discount === "refill"
      ? ` + ${PACK_DISCOUNT.refill * 100}% REFILL`
      : line.discount === "3-pack"
        ? ` + ${PACK_DISCOUNT["3-pack"] * 100}% 3-PACK`
        : "";
  return `${SALE.percent}% OFF${extra}`;
}
