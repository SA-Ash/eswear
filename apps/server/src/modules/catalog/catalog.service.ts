import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import {
  ErrorCode,
  type ProductDetail,
  type ProductListQuery,
  type ProductSummary,
  stockState,
  type Variant,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { StorageService } from "../../infra/storage/storage.types";
import { CatalogCache } from "./catalog-cache.service";
import { istDate } from "../../infra/clock/ist";
import { InventoryService } from "./inventory.service";
import { Product, type ProductRecord } from "./product.schema";
import { SaleService, toSale } from "./sale.service";

/** What pricing, cart and orders need to know about a SKU. */
export interface VariantInfo {
  sku: string;
  productId: string;
  slug: string;
  name: string;
  kind: "brief" | "accessory";
  hsn: string;
  mrpPaise: number;
  sellsInPacks: boolean;
  color: string;
  colorName: string;
  size: string;
  inseam: number | null;
  /** Product and variant both active. */
  active: boolean;
}

@Injectable()
export class CatalogService {
  constructor(
    @InjectModel(Product.name) private readonly products: Model<Product>,
    private readonly sales: SaleService,
    private readonly inventory: InventoryService,
    private readonly cache: CatalogCache,
    private readonly storage: StorageService,
  ) {}

  /** Shop listing (screen 02). Cached; refreshed on stock-state and sale changes. */
  list(query: ProductListQuery): Promise<ProductSummary[]> {
    const key = `list:${JSON.stringify(Object.entries(query).sort())}`;
    return this.cache.wrap(key, async () => {
      const filter: Record<string, unknown> = { active: true };
      if (query.inseam) filter.inseam = query.inseam;
      if (query.kind) filter.kind = query.kind;
      if (query.color) filter["colors.id"] = query.color;
      if (query.size) filter.variants = { $elemMatch: { size: query.size, active: true } };
      if (query.pack && query.pack !== "single") filter.sellsInPacks = true;
      const sort: Record<string, 1 | -1> =
        query.sort === "price_asc"
          ? { mrpPaise: 1, popularity: 1 }
          : query.sort === "price_desc"
            ? { mrpPaise: -1, popularity: 1 }
            : query.sort === "new"
              ? { createdAt: -1 }
              : { popularity: 1 };
      const rows = await this.products.find(filter).sort(sort).lean<ProductRecord[]>();
      const sales = await this.sales.activeSalesFor(rows.map((p) => p._id));
      const stock = await this.inventory.availability(rows.flatMap((p) => p.variants.map((v) => v.sku)));
      return Promise.all(
        rows.map((p) =>
          this.summary(
            p,
            sales.get(p._id.toString()) ?? null,
            p.variants.some((v) => v.active && (stock.get(v.sku)?.available ?? 0) > 0),
          ),
        ),
      );
    });
  }

  /** Product page (screen 03): variants with stock state, active sale with `endsAt`. */
  detail(slug: string): Promise<ProductDetail> {
    return this.cache.wrap(`detail:${slug}`, async () => {
      const p = await this.products.findOne({ slug, active: true }).lean<ProductRecord>();
      if (!p) throw new AppException(ErrorCode.PRODUCT_NOT_FOUND, HttpStatus.NOT_FOUND, "Product not found");
      const [sale, stock] = await Promise.all([
        this.sales.activeSaleFor(p._id),
        this.inventory.availability(p.variants.map((v) => v.sku)),
      ]);
      const variants: Variant[] = p.variants
        .filter((v) => v.active)
        .map((v) => {
          const s = stock.get(v.sku);
          const state = stockState(s?.available ?? 0, s?.lowStockThreshold);
          return {
            sku: v.sku,
            color: v.color,
            size: v.size,
            inseam: v.inseam ?? null,
            stock: state,
            left: state === "low" ? s!.available : null,
            restockEta: state === "out_of_stock" && s?.restockEta ? istDate(s.restockEta) : null,
          };
        });
      return {
        ...(await this.summary(
          p,
          sale,
          variants.some((v) => v.stock !== "out_of_stock"),
        )),
        description: p.description,
        accordions: p.accordions.map(({ title, body }) => ({ title, body })),
        variants,
      };
    });
  }

  /** Product + variant + MRP for each SKU (unknown SKUs are left out). Never cached: prices and checkout use it. */
  async getVariants(skus: string[]): Promise<Map<string, VariantInfo>> {
    const rows = await this.products.find({ "variants.sku": { $in: skus } }).lean<ProductRecord[]>();
    const out = new Map<string, VariantInfo>();
    for (const p of rows) {
      for (const v of p.variants) {
        if (!skus.includes(v.sku)) continue;
        out.set(v.sku, {
          sku: v.sku,
          productId: p._id.toString(),
          slug: p.slug,
          name: p.name,
          kind: p.kind,
          hsn: p.hsn,
          mrpPaise: p.mrpPaise,
          sellsInPacks: p.sellsInPacks,
          color: v.color,
          colorName: p.colors.find((c) => c.id === v.color)?.name ?? v.color,
          size: v.size,
          inseam: v.inseam ?? null,
          active: p.active && v.active,
        });
      }
    }
    return out;
  }

  /** Site search over active products: `$text` (stemmed words) or, failing that, word-prefix matches. */
  async searchProducts(q: string, limit = 6): Promise<ProductRecord[]> {
    const byScore = { score: { $meta: "textScore" } } as const;
    const hits = await this.products
      .find({ $text: { $search: q }, active: true }, byScore)
      .sort(byScore)
      .limit(limit)
      .lean<ProductRecord[]>();
    if (hits.length) return hits;
    const words = q
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"));
    return this.products
      .find({
        active: true,
        $and: words.map((re) => ({ $or: [{ name: re }, { keywords: re }, { description: re }] })),
      })
      .limit(limit)
      .lean<ProductRecord[]>();
  }

  /** Product by slug (active or not), or null. */
  findBySlug(slug: string): Promise<ProductRecord | null> {
    return this.products.findOne({ slug }).lean<ProductRecord>().exec();
  }

  productsByIds(ids: string[]): Promise<ProductRecord[]> {
    return this.products
      .find({ _id: { $in: ids } })
      .lean<ProductRecord[]>()
      .exec();
  }

  /** **Only `ratings.recompute` (T17) calls this:** `products.rating` is always derived from reviews. */
  async setRating(productId: string, rating: Product["rating"]): Promise<void> {
    await this.products.updateOne({ _id: productId }, { $set: { rating } });
  }

  async slugsFor(productIds: string[]): Promise<string[]> {
    const rows = await this.products.find({ _id: { $in: productIds } }, { slug: 1 }).lean<ProductRecord[]>();
    return rows.map((r) => r.slug);
  }

  async allSlugs(): Promise<string[]> {
    return (await this.products.find({ active: true }, { slug: 1 }).lean<ProductRecord[]>()).map(
      (r) => r.slug,
    );
  }

  private async summary(
    p: ProductRecord,
    sale: Parameters<typeof toSale>[0] | null,
    inStock: boolean,
  ): Promise<ProductSummary> {
    const images = await Promise.all(
      [...p.images]
        .sort((a, b) => a.order - b.order)
        .map(async (i) => ({ url: await this.imageUrl(i.key), alt: i.alt, color: i.color ?? null })),
    );
    return {
      id: p._id.toString(),
      slug: p.slug,
      name: p.name,
      kind: p.kind,
      inseam: p.inseam ?? null,
      mrpPaise: p.mrpPaise,
      colors: p.colors.map(({ id, name, hex }) => ({ id, name, hex })),
      sizes: [...new Set(p.variants.filter((v) => v.active).map((v) => v.size))],
      images,
      sale: sale ? toSale(sale) : null,
      rating: {
        avg: p.rating?.avg ?? 0,
        count: p.rating?.count ?? 0,
        histogram: Object.assign({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, p.rating?.histogram),
        trueToSizePct: p.rating?.trueToSizePct ?? null,
      },
      inStock,
    };
  }

  /** Bundled site photos (`/products/…`) are served by the web app; uploads come from storage. */
  private imageUrl(key: string): Promise<string> | string {
    // Admin-uploaded photos: public, long-cached (/v1/media, through the website's /api proxy).
    if (key.startsWith("catalog/")) return `/api/v1/media/${key}`;
    return key.startsWith("/") || key.startsWith("http") ? key : this.storage.signedGetUrl(key);
  }
}
