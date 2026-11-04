"use client";

import { useEffect, useSyncExternalStore } from "react";
import { type PricingPreview, type ProductDetail, type Quote, type QuoteRequest } from "@eswear/shared";
import { catalogApi } from "./api/shop";
import { quoteToSummary, type Summary } from "./pricing";
import {
  BASE_PRICE,
  PACK_DISCOUNT,
  SALE,
  SIZES,
  STYLES,
  formatPrice,
  getStock,
  getStyle,
  liveProduct,
  packPrice,
  skuFor,
  shortDate,
  type ColorId,
  type Pack,
  type Size,
} from "./catalog";

// Live catalog data from the API (stock states, the running sale, prices).
// Pages render from the static catalog first, then these take over once
// loaded, so nothing waits on the network to paint.

type Stock = ReturnType<typeof getStock>;

const MAX_AGE_MS = 60_000;

/** Tiny in-memory cache: one entry per key, shared by every component. */
function createCache<T>(load: (key: string) => Promise<T>) {
  const entries = new Map<string, { value?: T; at: number; pending?: Promise<void> }>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function ensure(key: string) {
    const e = entries.get(key);
    if (e?.pending || (e?.value !== undefined && Date.now() - e.at < MAX_AGE_MS)) return;
    const pending = load(key)
      .then((value) => {
        entries.set(key, { value, at: Date.now() });
      })
      .catch(() => {
        // Keep the old value (or the static fallback); try again on next use.
        entries.set(key, { value: e?.value, at: 0 });
      })
      .finally(emit);
    entries.set(key, { ...e, at: e?.at ?? 0, pending });
  }

  function useValue(key: string | null): T | undefined {
    useEffect(() => {
      if (key) ensure(key);
    }, [key]);
    return useSyncExternalStore(
      (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      () => (key ? entries.get(key)?.value : undefined),
      () => undefined,
    );
  }

  /** Drop everything (after stock may have changed, e.g. an order). */
  function invalidate() {
    for (const [k, e] of entries) entries.set(k, { ...e, at: 0 });
    emit();
  }

  return { useValue, invalidate };
}

const products = createCache<ProductDetail>((slug) => catalogApi.detail(slug));
const previews = createCache<PricingPreview>((sku) => catalogApi.preview(sku));

export const invalidateLiveCatalog = () => {
  products.invalidate();
  previews.invalidate();
};

function toStock(detail: ProductDetail | undefined, color: string, size: string): Stock | undefined {
  const v = detail?.variants.find((x) => x.color === color && x.size === size);
  if (!v) return undefined;
  if (v.stock === "out_of_stock") return { status: "out", backOn: v.restockEta ? shortDate(v.restockEta) : "soon" };
  if (v.stock === "low") return { status: "low", left: v.left ?? undefined };
  return { status: "in" };
}

/** `stockOf(color, size)` for a style: live when loaded, else the static demo states. */
export function useStock(slug: string) {
  const detail = products.useValue(slug);
  return (color: ColorId, size: Size): Stock => toStock(detail, color, size) ?? getStock(slug, color, size);
}

const SIZE_ORDER: string[] = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"];

/**
 * The sizes a product comes in: from the API once loaded (only active
 * variants), else the launch sizes. New sizes added in the catalog show up here.
 */
export function useSizes(slug: string): Size[] {
  const detail = products.useValue(slug);
  if (!detail?.sizes.length) return SIZES;
  return [...detail.sizes].sort((a, b) => SIZE_ORDER.indexOf(a) - SIZE_ORDER.indexOf(b)) as Size[];
}

export type Prices = {
  /** Rupees. */
  mrp: number;
  single: number;
  pack3: number;
  refill1: number;
  refill3: number;
  salePercent: number;
  saleEndsAt: string | null;
  planPercent: { pack3: number; refill: number };
  live: boolean;
};

const STATIC_PRICES: Prices = {
  mrp: BASE_PRICE,
  single: packPrice("single"),
  pack3: packPrice("3-pack"),
  refill1: packPrice("refill"),
  refill3: packPrice("refill", 3),
  salePercent: SALE.percent,
  saleEndsAt: null,
  planPercent: { pack3: PACK_DISCOUNT["3-pack"] * 100, refill: PACK_DISCOUNT.refill * 100 },
  live: false,
};

/** Every brief variant of a style costs the same, so one SKU's preview prices the style. */
const representativeSku = (slug: string) => {
  const style = getStyle(slug);
  if (!style) return null;
  // Any SKU of the product prices it (same MRP across colours / sizes).
  const live = liveProduct(slug);
  const first = live ? Object.values(live.skus)[0] : undefined;
  return first ?? skuFor(slug, "black", "M");
};

function toPrices(p: PricingPreview | undefined): Prices {
  if (!p) return STATIC_PRICES;
  const opt = (type: string, pairs: number) => p.options.find((o) => o.purchaseType === type && o.pairs === pairs);
  const rupees = (paise?: number, fallback = 0) => (paise === undefined ? fallback : paise / 100);
  return {
    mrp: rupees(opt("single", 1)?.mrp, BASE_PRICE),
    single: rupees(opt("single", 1)?.price, STATIC_PRICES.single),
    pack3: rupees(opt("pack3", 3)?.price, STATIC_PRICES.pack3),
    refill1: rupees(opt("refill", 1)?.price, STATIC_PRICES.refill1),
    refill3: rupees(opt("refill", 3)?.price, STATIC_PRICES.refill3),
    salePercent: p.sale?.percentOff ?? 0,
    saleEndsAt: p.sale?.endsAt ?? null,
    planPercent: STATIC_PRICES.planPercent,
    live: true,
  };
}

/** Prices for a style (rupees), from POST-free `GET /pricing/preview`. */
export function usePrices(slug: string): Prices {
  return toPrices(previews.useValue(representativeSku(slug)));
}

/** "40% OFF", or null when no sale is running. */
export const saleBadge = (p: Prices) => (p.salePercent ? `${p.salePercent}% OFF` : null);

const quotes = createCache<Quote>((key) => catalogApi.quote(JSON.parse(key) as QuoteRequest));

/** Server quote for arbitrary lines (Refill box previews, reorders). undefined while loading. */
export function useQuote(request: QuoteRequest | null): Quote | undefined {
  return quotes.useValue(request && request.lines.length ? JSON.stringify(request) : null);
}

/** A Refill box: every pair at the Refill price (picks may mix styles, so one line per pair). */
export function useBoxQuote(box: { slug: string; color: ColorId; size: Size }[]): Quote | undefined {
  return useQuote({
    lines: box.map((p, i) => ({ id: String(i), purchaseType: "refill", picks: [skuFor(p.slug, p.color, p.size)], qty: 1 })),
  });
}

/** Refill box price from the API (null until it arrives). */
export function useBoxSummary(box: { slug: string; color: ColorId; size: Size }[]): Summary | null {
  const quote = useBoxQuote(box);
  return quote ? quoteToSummary(quote) : null;
}

const allPreviews = createCache<Record<string, PricingPreview>>(async () => {
  const entries = await Promise.all(
    STYLES.map(async (s) => [s.slug, await catalogApi.preview(representativeSku(s.slug)!)] as const),
  );
  return Object.fromEntries(entries);
});

/** `pricesFor(slug)` for every style at once (shop grid, home page). */
export function useStylePrices(): (slug: string) => Prices {
  const all = allPreviews.useValue("all");
  return (slug) => toPrices(all?.[slug]);
}

/** Card price label for a pack, e.g. "₹2,427 / 3", with the MRP for the same pairs. */
export function cardPrice(p: Prices, pack: Pack) {
  const pairs = pack === "3-pack" ? 3 : 1;
  const price = pack === "3-pack" ? p.pack3 : pack === "refill" ? p.refill1 : p.single;
  return {
    price: pack === "3-pack" ? `${formatPrice(price)} / 3` : formatPrice(price),
    mrp: price < p.mrp * pairs ? formatPrice(p.mrp * pairs) : undefined,
    badge: saleBadge(p) ?? undefined,
  };
}

const allProducts = createCache<Record<string, ProductDetail>>(async () => {
  const entries = await Promise.all(STYLES.map(async (s) => [s.slug, await catalogApi.detail(s.slug)] as const));
  return Object.fromEntries(entries);
});

/** `stockOf(slug, color, size)` across every style (Refill box editor, wishlist). */
export function useStockAll() {
  const all = allProducts.useValue("all");
  return (slug: string, color: ColorId, size: Size): Stock => toStock(all?.[slug], color, size) ?? getStock(slug, color, size);
}
