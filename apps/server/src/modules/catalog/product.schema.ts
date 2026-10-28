import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import type { HydratedDocument, Types } from "mongoose";

@Schema({ _id: false })
export class ProductImage {
  /** Storage key, or a site path like `/products/black.jpg` for bundled photos. */
  @Prop({ required: true })
  key: string;

  @Prop({ required: true })
  alt: string;

  @Prop()
  color?: string;

  @Prop({ default: 0 })
  order: number;
}

@Schema({ _id: false })
export class ProductColor {
  /** `black` | `graphite` | `navy` | `sand`. */
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  hex: string;
}

@Schema({ _id: false })
export class ProductVariant {
  @Prop({ required: true })
  sku: string;

  @Prop({ required: true })
  color: string;

  /** null for accessories. */
  @Prop({ type: Number })
  inseam: number | null;

  @Prop({ required: true })
  size: string;

  @Prop({ default: true })
  active: boolean;
}

@Schema({ _id: false })
export class RatingSummary {
  @Prop({ default: 0 })
  avg: number;

  @Prop({ default: 0 })
  count: number;

  @Prop({ type: Object, default: () => ({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }) })
  histogram: Record<1 | 2 | 3 | 4 | 5, number>;

  @Prop({ type: Number, default: null })
  trueToSizePct: number | null;
}

/**
 * `products`: one document per style (Shielded Trunk, Boxer Brief, Long Brief,
 * wash bag) with its colours and variants embedded. Prices are MRP only;
 * PricingService (T09) applies sales and plans.
 * Indexes (migration): slug unique · variants.sku unique · { active, kind }.
 */
@Schema({ collection: "products", versionKey: false, timestamps: true })
export class Product {
  @Prop({ required: true })
  slug: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  kind: "brief" | "accessory";

  @Prop({ type: Number })
  inseam?: 3 | 5 | 7;

  @Prop({ default: "" })
  description: string;

  @Prop({ type: [{ title: String, body: String, _id: false }], default: [] })
  accordions: { title: string; body: string }[];

  @Prop({ type: [ProductImage], default: [] })
  images: ProductImage[];

  /** Per piece/pair, GST inclusive. */
  @Prop({ required: true })
  mrpPaise: number;

  /** HSN code for GST (T09 picks the rate). */
  @Prop({ required: true })
  hsn: string;

  @Prop({ type: [ProductColor], default: [] })
  colors: ProductColor[];

  @Prop({ type: [ProductVariant], default: [] })
  variants: ProductVariant[];

  @Prop({ type: RatingSummary, default: () => ({}) })
  rating: RatingSummary;

  /** Lower sorts first under "Most popular". */
  @Prop({ default: 100 })
  popularity: number;

  /** 3-packs and Refill are offered (briefs only). */
  @Prop({ default: false })
  sellsInPacks: boolean;

  /** Extra search words (inseam spelled out, colours…), in the text index with name and description. */
  @Prop({ default: "" })
  keywords: string;

  @Prop({ default: true })
  active: boolean;

  createdAt: Date;
  updatedAt: Date;
}

export type ProductDocument = HydratedDocument<Product>;
export type ProductRecord = Product & { _id: Types.ObjectId };
export const ProductSchema = SchemaFactory.createForClass(Product);
