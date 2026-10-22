import type { Metadata } from "next";
import WishlistView from "@/components/WishlistView";

export const metadata: Metadata = { title: "Wishlist | SWEAR" };

export default function AccountWishlistPage() {
  return <WishlistView embedded />;
}
