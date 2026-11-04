import { cacheLife, cacheTag } from "next/cache";
import type { ProductDetail, ProductSummary } from "@eswear/shared";
import type { ColorId, Inseam, LiveProduct, Size } from "./catalog";

/** Cache tag for everything the shop reads from the catalog (the API's revalidation hook purges it). */
export const CATALOG_TAG = "catalog";

const API = (process.env.API_ORIGIN ?? "http://localhost:4000").replace(/\/$/, "");

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API}/v1${path}`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Briefs on sale, as the admin portal set them up (name, description, photos,
 * colours, sizes, SKUs). Cached and tagged `catalog`; refreshed when the API
 * asks (admin edits) or after a few minutes. [] if the API can't be reached
 * (e.g. during a build): the shop then uses the built-in catalog.
 */
export async function getLiveProducts(): Promise<LiveProduct[]> {
  "use cache";
  cacheTag(CATALOG_TAG);
  cacheLife("minutes");
  try {
    const { items } = await getJson<{ items: ProductSummary[] }>("/products?kind=brief");
    const details = await Promise.all(
      items.map((p) => getJson<ProductDetail>(`/products/${encodeURIComponent(p.slug)}`)),
    );
    return details
      .filter((d) => d.inseam !== null && d.variants.length > 0)
      .map((d) => ({
        slug: d.slug,
        name: d.name,
        inseam: d.inseam as Inseam,
        description: d.description,
        accordions: d.accordions,
        mrpPaise: d.mrpPaise,
        colors: d.colors.map((c) => ({ id: c.id as ColorId, name: c.name, hex: c.hex })),
        sizes: d.sizes as Size[],
        images: d.images.map((i) => ({ url: i.url, alt: i.alt, color: i.color ?? null })),
        skus: Object.fromEntries(d.variants.map((v) => [`${v.color}/${v.size}`, v.sku])),
      }));
  } catch {
    return [];
  }
}
