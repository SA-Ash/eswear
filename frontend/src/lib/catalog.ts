// Mock catalog. Swap these exports for API calls once the backend is ready.

export type ColorId = "black" | "graphite" | "navy" | "sand";
export type Inseam = 3 | 5 | 7;
export type Size = "S" | "M" | "L" | "XL" | "XXL";
export type Pack = "single" | "3-pack" | "refill";

// Prices are in INR, MRP per pair, inclusive of GST.
export const BASE_PRICE = 1499;

// Site-wide sale on every brief. Pack / plan discounts apply on top of the
// sale price ("40% OFF + 15% REFILL").
export const SALE = { rate: 0.4, percent: 40 };
export const SALE_PRICE = Math.round(BASE_PRICE * (1 - SALE.rate));
export const PACK_DISCOUNT: Record<Pack, number> = {
  single: 0,
  "3-pack": 0.1,
  refill: 0.15,
};

export const COLORS: { id: ColorId; name: string; hex: string }[] = [
  { id: "black", name: "Black", hex: "#1c1c1c" },
  { id: "graphite", name: "Graphite", hex: "#4b4b4d" },
  { id: "navy", name: "Navy", hex: "#1f2b4d" },
  { id: "sand", name: "Sand", hex: "#d4c8b4" },
];

export const SIZES: Size[] = ["S", "M", "L", "XL", "XXL"];
export const INSEAMS: Inseam[] = [3, 5, 7];

export type Style = {
  slug: string;
  name: string;
  inseam: Inseam;
  description: string;
};

export const STYLES: Style[] = [
  {
    slug: "shield-trunk",
    name: "Shield Trunk",
    inseam: 3,
    description:
      "Pima cotton outer, a silver-woven shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband. Our shortest cut.",
  },
  {
    slug: "shield-boxer-brief",
    name: "Shield Boxer Brief",
    inseam: 5,
    description:
      "Pima cotton outer, a silver-woven shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband.",
  },
  {
    slug: "shield-long-brief",
    name: "Shield Long Brief",
    inseam: 7,
    description:
      "Pima cotton outer, a silver-woven shielding panel across the pouch and front pocket zone, flat seams and a brushed waistband. Extra leg for zero ride-up.",
  },
];

export const RATING = { score: 4.8, count: 1284 };

export function getStyle(slug: string) {
  return STYLES.find((s) => s.slug === slug);
}

export function getStyleByInseam(inseam: Inseam) {
  return STYLES.find((s) => s.inseam === inseam)!;
}

export function getColor(id: string) {
  return COLORS.find((c) => c.id === id);
}

type Stock = { status: "in" | "low" | "out"; left?: number; backOn?: string };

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
  detail: "Mesh, protects the shield panel in the machine",
  unitPrice: 199,
};

// Listing order for "Most popular"
export const POPULARITY: [string, ColorId][] = [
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

/* ---------- Photos ---------- */

// Product shots live in /public/products. Colors without a shot fall back to
// the dashed placeholder until one is added here.
const COLOR_PHOTOS: Partial<Record<ColorId, string>> = {
  black: "/products/black.jpg",
  graphite: "/products/graphite.jpg",
  navy: "/products/navy.jpg",
};

export function photoFor(color: ColorId) {
  return COLOR_PHOTOS[color];
}

export type GalleryImage = { label: string; src?: string };

export function galleryFor(color: ColorId): GalleryImage[] {
  return [
    { label: "Front, on model", src: COLOR_PHOTOS[color] },
    { label: "In the box", src: "/products/packaging.jpg" },
    { label: "Shield panel detail" },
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
    href: `/products/${slug}?color=${color}`,
    mrp,
    saleOff: mrp - sale,
    planOff: sale - unitPrice,
    unitPrice,
    variant: { slug, color, size },
  };
  if (pack === "3-pack") {
    return { ...base, id: `${slug}-3pack/${color}/${size}`, title: `${style.name} · 3-pack`, discount: "3-pack" };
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
export function discountBadge(line: Pick<CartLine, "saleOff" | "discount">) {
  if (!line.saleOff) return null;
  const extra =
    line.discount === "refill"
      ? ` + ${PACK_DISCOUNT.refill * 100}% REFILL`
      : line.discount === "3-pack"
        ? ` + ${PACK_DISCOUNT["3-pack"] * 100}% 3-PACK`
        : "";
  return `${SALE.percent}% OFF${extra}`;
}
