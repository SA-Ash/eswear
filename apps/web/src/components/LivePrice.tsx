"use client";

import ProductCard from "./ProductCard";
import { cardPrice, useStylePrices } from "@/lib/live";

type CardProps = Omit<React.ComponentProps<typeof ProductCard>, "price" | "mrp" | "badge">;

// A product card priced from the API, for server-rendered pages (home).
export default function LiveProductCard({ slug, ...props }: CardProps & { slug: string }) {
  const label = cardPrice(useStylePrices()(slug), "single");
  return <ProductCard {...props} price={label.price} mrp={label.mrp} badge={label.badge} />;
}
