"use client";

import Link from "next/link";
import { useState } from "react";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import { cartLineFor, formatPrice, getColor, getStyle, photoFor, shortDate } from "@/lib/catalog";
import { saleBadge, useStockAll, useStylePrices } from "@/lib/live";
import {
  addToCart,
  addWishlistToCart,
  notifyWhenBack,
  removeFromWishlist,
  shareWishlist,
  useSignedIn,
  useWishlist,
  type WishlistItem,
} from "@/lib/store";

const keyOf = (w: WishlistItem) => `${w.slug}/${w.color}/${w.size}`;

const cartLine = (w: WishlistItem) => cartLineFor(w.slug, w.color, w.size, "single");

// Saved items list. `embedded` drops the page padding so it can sit inside
// the account layout (/account/wishlist) as well as stand alone (/wishlist).
export default function WishlistView({ embedded = false }: { embedded?: boolean }) {
  const items = useWishlist();
  const signedIn = useSignedIn();
  const staticStock = useStockAll();
  const pricesFor = useStylePrices();
  const [added, setAdded] = useState<string[]>([]);
  const [notify, setNotify] = useState<string[]>([]);
  const [shared, setShared] = useState<string | null>(null);
  const [addingAll, setAddingAll] = useState(false);

  // Signed in, each item carries its live stock and price from the API.
  const stockOf = (w: WishlistItem) =>
    w.stock
      ? w.stock === "out_of_stock"
        ? { status: "out" as const, backOn: w.restockEta ? shortDate(w.restockEta) : undefined }
        : w.stock === "low"
          ? { status: "low" as const, left: w.left ?? undefined }
          : { status: "in" as const }
      : staticStock(w.slug, w.color, w.size);
  const priceOf = (w: WishlistItem) => {
    if (w.price) return { price: w.price.price / 100, mrp: w.price.mrp / 100, badge: w.price.badge };
    const p = pricesFor(w.slug);
    return { price: p.single, mrp: p.mrp, badge: saleBadge(p) };
  };

  const available = items.filter((w) => stockOf(w).status !== "out");
  const availableTotal = available.reduce((n, w) => n + priceOf(w).price, 0);

  async function add(w: WishlistItem) {
    if (await addToCart(cartLine(w))) setAdded((a) => [...a, keyOf(w)]);
  }

  async function addAll() {
    setAddingAll(true);
    await addWishlistToCart();
    setAdded(available.map(keyOf));
    setAddingAll(false);
  }

  async function share() {
    const link = await shareWishlist();
    if (!link) {
      setShared("Log in to share your list");
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      setShared("Link copied");
    } catch {
      setShared(link);
    }
    setTimeout(() => setShared(null), 2500);
  }

  async function askNotify(w: WishlistItem) {
    if (await notifyWhenBack(w)) setNotify((n) => [...n, keyOf(w)]);
    else if (!signedIn) setNotify((n) => [...n, `login:${keyOf(w)}`]);
  }

  return (
    <div className={embedded ? "" : "mx-auto max-w-[1440px] px-6 pb-24 pt-16 md:px-14"}>
      <div className="flex flex-wrap items-end justify-between gap-6 border-b border-line pb-7">
        <div>
          <h1 className="font-serif text-[clamp(3rem,5vw,4.5rem)] leading-none">Wishlist</h1>
          <p className="mt-4 text-[13px] text-ink/80">
            {items.length} saved {items.length === 1 ? "item" : "items"}. We&apos;ll email you if a
            saved size drops back in stock.
          </p>
        </div>
        {items.length > 0 && (
          <div className="flex gap-2 text-xs">
            <button onClick={share} className="border border-ink px-4 py-3 hover:bg-ink hover:text-white">
              {shared ?? "Share list"}
            </button>
            <button
              disabled={!available.length || addingAll}
              onClick={() => void addAll()}
              className="bg-ink px-4 py-3 text-white hover:bg-ink/85 disabled:bg-muted"
            >
              Add all to cart · {formatPrice(availableTotal)}
            </button>
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="py-24 text-center">
          <p className="text-sm text-muted">Nothing saved yet.</p>
          <Link href="/shop" className="link-underline mt-4 inline-block text-[13px]">
            Shop boxer briefs
          </Link>
        </div>
      ) : (
        <ul>
          {items.map((w) => {
            const style = getStyle(w.slug)!;
            const color = getColor(w.color)!;
            const stock = stockOf(w);
            const price = priceOf(w);
            const key = keyOf(w);
            return (
              <li
                key={key}
                className="grid grid-cols-[88px_1fr] items-center gap-x-5 gap-y-4 border-b border-line py-7 sm:grid-cols-[110px_1fr_auto_160px] sm:gap-x-8"
              >
                <Link href={`/products/${w.slug}?color=${w.color}&size=${w.size}`}>
                  <ImagePlaceholder
                    label={color.name}
                    src={photoFor(w.color)}
                    sizes="110px"
                    className="aspect-[4/5] w-full"
                  />
                </Link>
                <div className="text-xs">
                  <Link
                    href={`/products/${w.slug}?color=${w.color}&size=${w.size}`}
                    className="font-serif text-xl hover:underline"
                  >
                    {style.name}
                  </Link>
                  <p className="mt-1.5 text-muted">
                    {color.name} · {style.inseam}&quot; · Size {w.size}
                  </p>
                  <p
                    className={`mt-1.5 ${
                      stock.status === "in"
                        ? "text-success"
                        : stock.status === "low"
                          ? "text-accent"
                          : "text-muted"
                    }`}
                  >
                    {stock.status === "in" && "In stock"}
                    {stock.status === "low" && ("left" in stock && stock.left ? `Only ${stock.left} left` : "Only a few left")}
                    {stock.status === "out" &&
                      ("backOn" in stock && stock.backOn && stock.backOn !== "soon"
                        ? `Out of stock · back ${stock.backOn}`
                        : "Out of stock")}
                  </p>
                  <button
                    onClick={() => void removeFromWishlist(w)}
                    className="link-underline mt-4 text-muted hover:text-ink"
                  >
                    Remove
                  </button>
                </div>
                <p className="col-start-2 text-sm sm:col-start-auto sm:px-10">
                  {formatPrice(price.price)}
                  {price.price < price.mrp && (
                    <>
                      <s className="ml-1.5 text-xs text-muted">{formatPrice(price.mrp)}</s>
                      <span className="mt-1 block text-[11px] text-ink/70">
                        {price.badge ? `${price.badge.toLowerCase().replace(" off", "")} off · ` : ""}save {formatPrice(price.mrp - price.price)}
                      </span>
                    </>
                  )}
                </p>
                <div className="col-start-2 sm:col-start-auto">
                  {stock.status === "out" ? (
                    <button
                      onClick={() => void askNotify(w)}
                      className="w-full border border-ink py-3.5 text-xs hover:bg-ink hover:text-white"
                    >
                      {w.notifyOnRestock || notify.includes(key)
                        ? "We'll email you"
                        : notify.includes(`login:${key}`)
                          ? "Log in to get alerts"
                          : "Notify me"}
                    </button>
                  ) : (
                    <button
                      onClick={() => void add(w)}
                      className="w-full bg-ink py-3.5 text-xs text-white hover:bg-ink/85"
                    >
                      {added.includes(key) ? "Added ✓" : "Add to cart"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
