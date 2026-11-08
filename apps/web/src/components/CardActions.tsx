"use client";

import { useEffect, useRef, useState } from "react";
import { cartLineFor, getColor, getStyle, packColorsFor, type ColorId, type Pack, type Size } from "@/lib/catalog";
import { useStock } from "@/lib/live";
import { addToCart, setCartQty, toggleWishlist, useCart, useWishlist } from "@/lib/store";
import { AnimatedHeart, DashingCart, Ripple, useReplay } from "./ActionIcons";

const DASH_MS = 750; // matches the cart-dash animation in globals.css

const pill = "flex h-9 items-center rounded-full bg-white/90 text-ink shadow-sm backdrop-blur";

// Quick wishlist / add-to-cart buttons shown over a product card's image.
// After the cart "dash", the bag button widens into a − qty + stepper.
export default function CardActions({
  slug,
  color,
  size = "M",
  pack = "single",
}: {
  slug: string;
  color: ColorId;
  size?: Size;
  pack?: Pack;
}) {
  const wishlist = useWishlist();
  const { items } = useCart();
  const [cartPlay, playCart] = useReplay();
  const [heartPlay, playHeart] = useReplay();
  const [dashing, setDashing] = useState(false);
  // The quantity shown right away while the cart catches up (null = the cart's own).
  const [shownQty, setShownQty] = useState<number | null>(null);
  const wantedQty = useRef<number | null>(null);
  const syncing = useRef(false);
  const cartQty = useRef(0);

  useEffect(() => {
    if (!dashing) return;
    const t = setTimeout(() => setDashing(false), DASH_MS);
    return () => clearTimeout(t);
  }, [dashing]);

  const style = getStyle(slug)!;
  const isPack = pack === "3-pack";
  const colorName = isPack ? "3-pack" : getColor(color)!.name;
  const line = cartLineFor(slug, color, size, pack);
  const serverQty = items.find((i) => i.id === line.id)?.qty ?? 0;
  const qty = shownQty ?? serverQty;
  useEffect(() => {
    cartQty.current = serverQty;
  }, [serverQty]);
  const saved = wishlist.some((w) => w.slug === slug && w.color === color && w.size === size);
  const stockOf = useStock(slug);
  const soldOut = (isPack ? packColorsFor(slug) : [color]).some((c) => stockOf(c, size).status === "out");
  const showStepper = qty > 0 && !dashing;

  function save() {
    if (!saved) playHeart();
    void toggleWishlist({ slug, color, size });
  }

  // One request at a time until the cart matches the latest click.
  async function syncQty() {
    if (syncing.current) return;
    syncing.current = true;
    while (wantedQty.current !== null) {
      const want = wantedQty.current;
      wantedQty.current = null;
      if (cartQty.current === 0 && want > 0) {
        if (await addToCart(line, want)) cartQty.current = want;
      } else {
        await setCartQty(line.id, want);
        cartQty.current = want;
      }
    }
    syncing.current = false;
    setShownQty(null);
  }

  function changeQty(n: number) {
    setShownQty(n);
    wantedQty.current = n;
    void syncQty();
  }

  function add() {
    if (dashing) return;
    playCart();
    setDashing(true);
    changeQty(qty + 1);
  }

  const stepBtn = "flex h-9 w-8 items-center justify-center text-base leading-none hover:text-ink/60";

  return (
    <div className="absolute right-3 top-3 z-10 flex gap-2">
      {/* The wishlist holds single pairs: no heart on a 3-pack. */}
      {!isPack && (
        <button
          type="button"
          onClick={save}
          aria-pressed={saved}
          aria-label={`${saved ? "Remove" : "Save"} ${style.name}, ${colorName}, size ${size} ${saved ? "from" : "to"} wishlist`}
          className={`${pill} relative w-9 justify-center transition-colors hover:bg-white`}
        >
          <Ripple play={heartPlay} round />
          <AnimatedHeart filled={saved} play={heartPlay} size={15} />
        </button>
      )}

      <div
        className={`${pill} overflow-hidden transition-[width] duration-300 ease-out ${
          showStepper ? "w-[100px]" : "w-9"
        }`}
      >
        {showStepper ? (
          <div className="flex w-full animate-fade-in items-center justify-between">
            <button
              type="button"
              onClick={() => changeQty(qty - 1)}
              aria-label={qty === 1 ? `Remove ${style.name} from cart` : "Decrease quantity"}
              className={stepBtn}
            >
              −
            </button>
            <span key={qty} aria-live="polite" className="animate-badge-pop text-xs font-medium tabular-nums">
              {qty}
            </span>
            <button
              type="button"
              onClick={() => changeQty(Math.min(10, qty + 1))}
              aria-label="Increase quantity"
              className={stepBtn}
            >
              +
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={add}
            disabled={soldOut}
            aria-label={soldOut ? `${style.name} sold out in ${size}` : `Add ${style.name}, ${colorName}, size ${size} to cart`}
            title={soldOut ? `Sold out in ${size}` : `Add size ${size} to cart`}
            className="flex h-9 w-9 shrink-0 items-center justify-center disabled:cursor-default disabled:opacity-50"
          >
            {/* Only animate during an add, not when the bag remounts after the stepper collapses */}
            <DashingCart play={dashing ? cartPlay : 0} size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
