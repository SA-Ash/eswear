import type { Metadata } from "next";
import { Suspense } from "react";
import SharedWishlist from "./SharedWishlist";

export const metadata: Metadata = { title: "Shared wishlist | SWEAR", robots: { index: false } };

export default function SharedWishlistPage() {
  return (
    <Suspense>
      <SharedWishlist />
    </Suspense>
  );
}
