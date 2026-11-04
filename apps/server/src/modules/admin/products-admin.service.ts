import { randomUUID } from "node:crypto";
import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type Model, Types } from "mongoose";
import sharp from "sharp";
import {
  COLOR_CODES,
  COLOR_IDS,
  type ColorId,
  ErrorCode,
  type Inseam,
  SIZES,
  type Size,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { StorageService } from "../../infra/storage/storage.types";
import { CatalogCache } from "../catalog/catalog-cache.service";
import { COLORS } from "../catalog/catalog.seed";
import { InventoryItem } from "../catalog/inventory.schema";
import { Product, type ProductImage, type ProductRecord } from "../catalog/product.schema";
import { catalogPaths, RevalidationService } from "../catalog/revalidation.service";
import { SaleEvent } from "../catalog/sale-event.schema";
import type { StaffUser } from "./staff.service";

/** Product photos: what the portal accepts, and where processed copies live (served by /v1/media). */
export const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PRODUCT_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
export const CATALOG_PREFIX = "catalog/";
const rawPrefix = (staffId: string) => `uploads/product_image/${staffId}/`;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export const PALETTE = COLOR_IDS.map((id) => ({ id, name: COLORS[id].name, hex: COLORS[id].hex }));

export interface ProductPatch {
  name?: string;
  description?: string;
  accordions?: { title: string; body: string }[];
  mrpPaise?: number;
  hsn?: string;
  popularity?: number;
  keywords?: string;
  sellsInPacks?: boolean;
  active?: boolean;
}

export interface NewProduct {
  name: string;
  slug?: string;
  /** 2–5 capital letters, the start of every SKU (e.g. SBB). */
  styleCode: string;
  inseam: Inseam;
  description: string;
  mrpPaise: number;
  hsn?: string;
  colors: ColorId[];
  sizes: Size[];
  sellsInPacks?: boolean;
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

const sizeOrder = (s: string) => {
  const i = (SIZES as readonly string[]).indexOf(s);
  return i < 0 ? 99 : i;
};

/**
 * Admin portal → Products (admins and super admins): content, MRP, photos,
 * which colours / sizes are on sale, and new products. Every change drops the
 * catalog cache and asks the website to rebuild the shop pages.
 */
@Injectable()
export class ProductsAdminService {
  constructor(
    @InjectModel(Product.name) private readonly products: Model<Product>,
    @InjectModel(InventoryItem.name) private readonly inventory: Model<InventoryItem>,
    @InjectModel(SaleEvent.name) private readonly sales: Model<SaleEvent>,
    private readonly storage: StorageService,
    private readonly cache: CatalogCache,
    private readonly revalidation: RevalidationService,
  ) {}

  async list() {
    const rows = await this.products
      .find()
      .sort({ active: -1, popularity: 1, name: 1 })
      .lean<ProductRecord[]>();
    return {
      items: rows.map((p) => ({
        id: p._id.toString(),
        slug: p.slug,
        name: p.name,
        kind: p.kind,
        inseam: p.inseam ?? null,
        active: p.active,
        mrpPaise: p.mrpPaise,
        image: this.firstImage(p),
        colors: p.colors.map((c) => c.name),
        variantsOnSale: p.variants.filter((v) => v.active).length,
        variants: p.variants.length,
        updatedAt: p.updatedAt,
      })),
      palette: PALETTE,
      sizes: SIZES,
    };
  }

  async detail(id: string) {
    const p = await this.find(id);
    const stock = new Map(
      (await this.inventory.find({ sku: { $in: p.variants.map((v) => v.sku) } }).lean()).map((r) => [
        r.sku,
        r.available,
      ]),
    );
    const sale = await this.sales.findOne({ name: "Launch sale" }, { productIds: 1 }).lean();
    return {
      id: p._id.toString(),
      slug: p.slug,
      name: p.name,
      kind: p.kind,
      inseam: p.inseam ?? null,
      /** In the launch sale (an empty product list there means every product). */
      inSale:
        !!sale &&
        (sale.productIds.length === 0 || sale.productIds.some((x) => x.toString() === p._id.toString())),
      description: p.description,
      accordions: p.accordions,
      mrpPaise: p.mrpPaise,
      hsn: p.hsn,
      popularity: p.popularity,
      keywords: p.keywords,
      sellsInPacks: p.sellsInPacks,
      active: p.active,
      images: [...p.images]
        .sort((a, b) => a.order - b.order)
        .map((i) => ({ key: i.key, url: this.url(i.key), alt: i.alt, color: i.color ?? null })),
      colors: p.colors,
      variants: [...p.variants]
        .sort((a, b) => a.color.localeCompare(b.color) || sizeOrder(a.size) - sizeOrder(b.size))
        .map((v) => ({
          sku: v.sku,
          color: v.color,
          size: v.size,
          active: v.active,
          available: stock.get(v.sku) ?? 0,
        })),
      palette: PALETTE,
      sizes: SIZES,
      updatedAt: p.updatedAt,
    };
  }

  async update(id: string, patch: ProductPatch) {
    const p = await this.find(id);
    const set: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch))
      if (v !== undefined) set[k] = typeof v === "string" ? v.trim() : v;
    if (patch.active && !p.variants.some((v) => v.active)) {
      throw this.bad("Put at least one colour and size on sale before showing the product");
    }
    await this.products.updateOne({ _id: p._id }, { $set: set });
    await this.changed(p.slug);
    return this.detail(id);
  }

  /** Turns variants on / off sale. Colours shown = colours with something on sale. */
  async setVariants(id: string, changes: { sku: string; active: boolean }[]) {
    const p = await this.find(id);
    const bySku = new Map(changes.map((c) => [c.sku, c.active]));
    const unknown = changes.find((c) => !p.variants.some((v) => v.sku === c.sku));
    if (unknown) throw this.bad(`${unknown.sku} isn't part of this product`);
    const variants = p.variants.map((v) => ({ ...v, active: bySku.get(v.sku) ?? v.active }));
    if (p.active && !variants.some((v) => v.active)) {
      throw this.bad("A product on sale needs at least one colour and size; hide the product first");
    }
    await this.products.updateOne({ _id: p._id }, { $set: { variants, colors: this.colorsFor(variants) } });
    await this.changed(p.slug);
    return this.detail(id);
  }

  /** Adds colour × size combinations (on sale, 0 in stock: add stock under Inventory). */
  async addVariants(id: string, input: { colors: ColorId[]; sizes: Size[] }) {
    const p = await this.find(id);
    if (p.kind !== "brief") throw this.bad("Only briefs have colours and sizes");
    const code = p.variants[0]?.sku.split("-")[0];
    if (!code) throw this.bad("This product has no SKUs to follow");
    const inseam = p.inseam ?? 0;
    const existing = new Set(p.variants.map((v) => v.sku));
    const added = input.colors.flatMap((color) =>
      input.sizes
        .map((size) => ({
          sku: `${code}-${inseam}-${COLOR_CODES[color]}-${size}`,
          color,
          inseam: p.inseam ?? null,
          size,
          active: true,
        }))
        .filter((v) => !existing.has(v.sku)),
    );
    if (!added.length) throw this.bad("Those colours and sizes are already there");
    const variants = [...p.variants, ...added];
    await this.products.updateOne({ _id: p._id }, { $set: { variants, colors: this.colorsFor(variants) } });
    await this.createStockRows(
      p._id,
      added.map((v) => v.sku),
    );
    await this.changed(p.slug);
    return this.detail(id);
  }

  /** A new brief style. Starts hidden (draft) with 0 stock; add photos and stock, then show it. */
  async create(input: NewProduct) {
    const slug = slugify(input.slug || input.name);
    if (!slug) throw this.bad("Give the product a name");
    if (await this.products.exists({ slug })) {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        `A product already uses /shop/${slug}`,
        {
          slug: "Already in use",
        },
      );
    }
    const code = input.styleCode.toUpperCase();
    if (await this.products.exists({ "variants.sku": new RegExp(`^${code}-`) })) {
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, `Style code ${code} is already used`, {
        styleCode: "Already in use",
      });
    }
    const variants = input.colors.flatMap((color) =>
      input.sizes.map((size) => ({
        sku: `${code}-${input.inseam}-${COLOR_CODES[color]}-${size}`,
        color,
        inseam: input.inseam,
        size,
        active: true,
      })),
    );
    const doc = await this.products.create({
      slug,
      name: input.name.trim(),
      kind: "brief",
      inseam: input.inseam,
      description: input.description.trim(),
      accordions: [],
      images: [],
      mrpPaise: input.mrpPaise,
      hsn: input.hsn?.trim() || "6107",
      colors: this.colorsFor(variants),
      variants,
      popularity: 100,
      keywords:
        `${input.name} ${input.inseam} inch ${input.colors.map((c) => COLORS[c].name).join(" ")}`.toLowerCase(),
      sellsInPacks: input.sellsInPacks ?? true,
      active: false,
    });
    await this.createStockRows(
      doc._id,
      variants.map((v) => v.sku),
    );
    await this.changed(slug);
    return this.detail(doc._id.toString());
  }

  /** Super admin: put the product in / take it out of the launch sale (Pricing sets the discount). */
  async setInSale(id: string, inSale: boolean) {
    const p = await this.find(id);
    const sale = await this.sales.findOne({ name: "Launch sale" });
    if (!sale) throw this.bad("There's no launch sale to add it to");
    if (sale.productIds.length === 0 && !inSale) {
      // "Every product" → every product but this one.
      const all = await this.products.find({ _id: { $ne: p._id } }, { _id: 1 }).lean();
      sale.productIds = all.map((x) => x._id);
    } else if (inSale) {
      if (!sale.productIds.some((x) => x.toString() === id)) sale.productIds.push(p._id);
    } else {
      sale.productIds = sale.productIds.filter((x) => x.toString() !== id);
    }
    await sale.save();
    await this.changed(p.slug);
    return this.detail(id);
  }

  // ── Photos ──

  async presignImage(by: StaffUser, contentType: string, size: number) {
    if (!(PRODUCT_IMAGE_TYPES as readonly string[]).includes(contentType))
      throw this.bad("Use a JPEG, PNG or WebP image");
    if (size > PRODUCT_IMAGE_MAX_BYTES) throw this.bad(`Max ${PRODUCT_IMAGE_MAX_BYTES / (1024 * 1024)} MB`);
    const key = `${rawPrefix(by.id)}${randomUUID()}.${EXT[contentType]}`;
    const upload = await this.storage.presignPut(key, contentType, size);
    return { key, uploadUrl: upload.url, method: upload.method, headers: upload.headers };
  }

  /** The uploaded file → a 2000 px WebP under catalog/, added to the product's photos. */
  async addImage(by: StaffUser, id: string, input: { key: string; alt: string; color?: ColorId | null }) {
    const p = await this.find(id);
    if (!input.key.startsWith(rawPrefix(by.id)) || input.key.includes(".."))
      throw this.bad("Upload the photo first");
    const head = await this.storage.head(input.key);
    if (!head || head.size === 0 || head.size > PRODUCT_IMAGE_MAX_BYTES)
      throw this.bad("Upload the photo first");
    let data: Buffer;
    try {
      data = await sharp(await this.storage.get(input.key), { limitInputPixels: 60_000_000 })
        .rotate()
        .resize(2000, 2000, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
    } catch {
      throw this.bad("That file isn't an image we can read");
    }
    const key = `${CATALOG_PREFIX}${p._id.toString()}/${randomUUID()}.webp`;
    await this.storage.put(key, data, "image/webp");
    await this.storage.delete(input.key).catch(() => {});
    const order = Math.max(-1, ...p.images.map((i) => i.order)) + 1;
    const image: ProductImage = {
      key,
      alt: input.alt.trim() || p.name,
      order,
      ...(input.color ? { color: input.color } : {}),
    };
    await this.products.updateOne({ _id: p._id }, { $push: { images: image } });
    await this.changed(p.slug);
    return this.detail(id);
  }

  /** Reorder (list order = display order), edit alt text / colour, or drop photos (omitted ones are removed). */
  async setImages(id: string, images: { key: string; alt: string; color?: ColorId | null }[]) {
    const p = await this.find(id);
    const known = new Map(p.images.map((i) => [i.key, i]));
    if (images.some((i) => !known.has(i.key))) throw this.bad("Unknown photo");
    const next: ProductImage[] = images.map((i, order) => ({
      key: i.key,
      alt: i.alt.trim() || p.name,
      order,
      ...(i.color ? { color: i.color } : {}),
    }));
    await this.products.updateOne({ _id: p._id }, { $set: { images: next } });
    const kept = new Set(next.map((i) => i.key));
    for (const old of p.images)
      if (!kept.has(old.key) && old.key.startsWith(CATALOG_PREFIX))
        await this.storage.delete(old.key).catch(() => {});
    await this.changed(p.slug);
    return this.detail(id);
  }

  // ── Helpers ──

  /** Public URL: uploaded photos go through /v1/media (long cache); bundled ones are site paths. */
  url(key: string) {
    return key.startsWith(CATALOG_PREFIX) ? `/api/v1/media/${key}` : key;
  }

  private firstImage(p: ProductRecord) {
    const i = [...p.images].sort((a, b) => a.order - b.order)[0];
    return i ? this.url(i.key) : null;
  }

  private colorsFor(variants: { color: string; active: boolean }[]) {
    const on = new Set(variants.filter((v) => v.active).map((v) => v.color));
    return PALETTE.filter((c) => on.has(c.id));
  }

  private async createStockRows(productId: Types.ObjectId, skus: string[]) {
    for (const sku of skus) {
      await this.inventory.updateOne(
        { sku },
        {
          $setOnInsert: {
            sku,
            productId,
            onHand: 0,
            available: 0,
            reserved: 0,
            committedRefill: 0,
            lowStockThreshold: 10,
          },
        },
        { upsert: true },
      );
    }
  }

  private async changed(slug: string) {
    await this.cache.invalidate();
    await this.revalidation.revalidate(catalogPaths([slug]));
  }

  private async find(id: string) {
    if (!Types.ObjectId.isValid(id)) throw this.notFound();
    const p = await this.products.findById(id).lean<ProductRecord>();
    if (!p) throw this.notFound();
    return p;
  }

  private notFound() {
    return new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Product not found");
  }

  private bad(message: string) {
    return new AppException(ErrorCode.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
  }
}
