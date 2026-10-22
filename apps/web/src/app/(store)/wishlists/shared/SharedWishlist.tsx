"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { SharedWishlist as SharedList } from "@eswear/shared";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import { api, errorMessage } from "@/lib/api/client";
import { formatPrice, photoFor, type ColorId } from "@/lib/catalog";

// Read-only view of someone's wishlist: /wishlists/shared?token=… (from POST /me/wishlist/share).
export default function SharedWishlist() {
  const token = useSearchParams().get("token") ?? "";
  const [list, setList] = useState<SharedList | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    api
      .get<SharedList>(`/wishlists/shared/${encodeURIComponent(token)}`)
      .then((r) => setList(r.data))
      .catch((err) => setError(errorMessage(err)));
  }, [token]);

  if (error || !token) {
    return (
      <div className="mx-auto max-w-md px-6 py-28 text-center">
        <h1 className="font-serif text-5xl">List not found</h1>
        <p className="mt-4 text-[13px] text-ink/80">{error ?? "This link is missing its code."}</p>
        <Link href="/shop" className="mt-8 inline-block bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85">
          Shop boxer briefs
        </Link>
      </div>
    );
  }
  if (!list) return <div className="min-h-[60vh]" aria-busy="true" />;

  return (
    <div className="mx-auto max-w-[1440px] px-6 pb-24 pt-16 md:px-14">
      <h1 className="font-serif text-[clamp(3rem,5vw,4.5rem)] leading-none">{list.ownerName}&apos;s wishlist</h1>
      <p className="mt-4 border-b border-line pb-7 text-[13px] text-ink/80">
        {list.items.length} saved {list.items.length === 1 ? "item" : "items"}
      </p>
      <ul>
        {list.items.map((w) => (
          <li key={w.sku} className="grid grid-cols-[88px_1fr_auto] items-center gap-5 border-b border-line py-7 sm:grid-cols-[110px_1fr_auto]">
            <Link href={`/products/${w.slug}?color=${w.color}&size=${w.size}`}>
              <ImagePlaceholder label={w.colorName} src={photoFor(w.color as ColorId)} sizes="110px" className="aspect-[4/5] w-full" />
            </Link>
            <div className="text-xs">
              <Link href={`/products/${w.slug}?color=${w.color}&size=${w.size}`} className="font-serif text-xl hover:underline">
                {w.name}
              </Link>
              <p className="mt-1.5 text-muted">
                {w.colorName} · {w.inseam}&quot; · Size {w.size}
              </p>
              <p className={`mt-1.5 ${w.stock === "out_of_stock" ? "text-muted" : "text-success"}`}>
                {w.stock === "out_of_stock" ? "Out of stock" : w.stock === "low" ? "Only a few left" : "In stock"}
              </p>
            </div>
            {w.price && (
              <p className="text-sm">
                {formatPrice(w.price.price / 100)}
                {w.price.price < w.price.mrp && <s className="ml-1.5 text-xs text-muted">{formatPrice(w.price.mrp / 100)}</s>}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
