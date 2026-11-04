"use client";

import { type LiveProduct, registerProducts } from "@/lib/catalog";

/**
 * Loads the API's products into the storefront catalog before anything below
 * renders (server and client get the same list, so hydration matches).
 */
export default function CatalogBoot({ products, children }: { products: LiveProduct[]; children: React.ReactNode }) {
  registerProducts(products);
  return <>{children}</>;
}
