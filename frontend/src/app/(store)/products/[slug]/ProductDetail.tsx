"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BASE_PRICE,
  PACK_DISCOUNT,
  SALE,
  SALE_PRICE,
  COLORS,
  INSEAMS,
  SIZES,
  cartLineFor,
  formatPrice,
  galleryFor,
  getColor,
  getStock,
  getStyleByInseam,
  packPrice,
  type ColorId,
  type Size,
  type Style,
} from "@/lib/catalog";
import { addToCart, averageRating, toggleWishlist, useReviews, useWishlist } from "@/lib/store";
import SaleBadge from "@/components/SaleBadge";
import ProductGallery from "./ProductGallery";
import SizeGuide from "./SizeGuide";
import { AnimatedHeart, DashingCart, Ripple, useReplay } from "@/components/ActionIcons";

type Plan = "one-time" | "refill";

const ACCORDION = [
  {
    title: "How the shielding works",
    body: "A silver-plated polyamide panel sits between two layers of Pima cotton across the pouch and front pocket line. Silver is highly conductive, so the panel reflects radio-frequency energy from your phone away from the body — about 99% attenuation from 600 MHz to 6 GHz in independent lab tests.",
  },
  {
    title: "Fabric & care",
    body: "Outer: 94% Pima cotton, 6% elastane. Shield panel: silver-plated polyamide. Machine wash cold in the mesh wash bag, tumble dry low. No bleach or fabric softener — they coat the silver. Shielding is tested to 100+ washes.",
  },
  {
    title: "Fit & sizing",
    body: "True to size with a close, non-compressive fit. If you're between sizes, size up. S 28–30\", M 31–33\", L 34–36\", XL 37–39\", XXL 40–42\" waist.",
  },
  {
    title: "Shipping & 60-night trial",
    body: "Free standard delivery on orders over ₹999, ₹79 otherwise. Wear them for up to 60 nights — if they're not your favorite pair, send them back worn for a full refund.",
  },
];

export default function ProductDetail({ style }: { style: Style }) {
  const params = useSearchParams();
  const [colorId, setColorId] = useState<ColorId>(
    () => COLORS.find((c) => c.id === params.get("color"))?.id ?? "black",
  );
  const [size, setSize] = useState<Size>(
    () => SIZES.find((s) => s === params.get("size")) ?? "M",
  );
  const [plan, setPlan] = useState<Plan>(
    params.get("plan") === "refill" ? "refill" : "one-time",
  );
  const [added, setAdded] = useState(false);
  const wishlist = useWishlist();
  const reviews = useReviews();

  const color = getColor(colorId)!;
  const stock = getStock(style.slug, colorId, size);
  const soldOut = stock.status === "out";
  const price = plan === "refill" ? packPrice("refill") : SALE_PRICE;
  const saved = wishlist.some(
    (w) => w.slug === style.slug && w.color === colorId && w.size === size,
  );

  function selectColor(id: ColorId) {
    setColorId(id);
    // Keep the chosen size only if it's available in the new color
    if (getStock(style.slug, id, size).status === "out") setSize("M");
    setAdded(false);
  }

  // Flip the button back from "Added" after a moment so it can be pressed again.
  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(false), 2500);
    return () => clearTimeout(t);
  }, [added]);

  const [cartPlay, playCart] = useReplay();
  const [heartPlay, playHeart] = useReplay();

  function handleToggleWishlist() {
    // Only celebrate saving; removing is quiet.
    if (!saved) playHeart();
    toggleWishlist({ slug: style.slug, color: colorId, size });
  }

  function handleAdd() {
    if (soldOut) return;
    playCart();
    addToCart(cartLineFor(style.slug, colorId, size, plan === "refill" ? "refill" : "single"));
    setAdded(true);
  }

  return (
    <>
      <ProductGallery images={galleryFor(colorId)} />
      <div className="lg:max-w-[460px] lg:pt-4">
        <nav className="text-xs text-muted">
          <Link href="/shop" className="hover:text-ink">Shop</Link> /{" "}
          <Link href="/shop" className="hover:text-ink">Boxer Briefs</Link>
        </nav>
        <h1 className="mt-5 font-serif text-[clamp(2.5rem,4vw,3.25rem)] leading-none">
          {style.name}
        </h1>
        <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-xl">{formatPrice(SALE_PRICE)}</span>
          <s className="text-sm text-muted">{formatPrice(BASE_PRICE)}</s>
          <SaleBadge>{SALE.percent}% OFF</SaleBadge>
        </div>
        <p className="mt-2 text-xs">
          <span className="text-success">You save {formatPrice(BASE_PRICE - SALE_PRICE)}</span>
          <span className="text-muted">
            {"  "}MRP incl. of all taxes ·{" "}
            <Link href="/reviews" className="hover:text-ink hover:underline">
              {reviews.length
                ? `★ ${averageRating(reviews).toFixed(1)} · ${reviews.length} ${reviews.length === 1 ? "review" : "reviews"}`
                : "No reviews yet"}
            </Link>
          </span>
        </p>
        <p className="mt-6 text-[14px] leading-relaxed text-ink/80">{style.description}</p>

        {/* Color */}
        <p className="mt-6 text-xs">
          <span className="text-muted">Color:</span> {color.name}
        </p>
        <div className="mt-3 flex gap-3">
          {COLORS.map((c) => (
            <button
              key={c.id}
              aria-label={c.name}
              aria-pressed={c.id === colorId}
              title={c.name}
              onClick={() => selectColor(c.id)}
              className={`h-[22px] w-[22px] rounded-full ring-offset-2 ring-offset-bg ${
                c.id === colorId ? "ring-1 ring-ink" : "hover:ring-1 hover:ring-line"
              }`}
              style={{ background: c.hex }}
            />
          ))}
        </div>

        {/* Inseam */}
        <p className="mt-7 text-xs text-muted">Inseam</p>
        <div className="mt-3 grid grid-cols-3">
          {INSEAMS.map((i) => {
            const active = i === style.inseam;
            const target = getStyleByInseam(i);
            return (
              <Link
                key={i}
                href={`/products/${target.slug}?color=${colorId}&size=${size}${
                  plan === "refill" ? "&plan=refill" : ""
                }`}
                replace
                scroll={false}
                aria-current={active ? "true" : undefined}
                className={`-ml-px border py-3 text-center text-xs first:ml-0 ${
                  active ? "relative z-10 border-ink bg-ink text-white" : "border-line hover:border-ink"
                }`}
              >
                {i}&quot;
              </Link>
            );
          })}
        </div>

        {/* Size */}
        <div className="mt-7 flex items-center justify-between text-xs">
          <span className="text-muted">Size</span>
          <SizeGuide
            selected={size}
            isAvailable={(s) => getStock(style.slug, colorId, s).status !== "out"}
            onSelect={(s) => {
              setSize(s);
              setAdded(false);
            }}
          />
        </div>
        <div className="mt-3 grid grid-cols-5 gap-2">
          {SIZES.map((s) => {
            const out = getStock(style.slug, colorId, s).status === "out";
            return (
              <button
                key={s}
                disabled={out}
                aria-pressed={s === size}
                onClick={() => {
                  setSize(s);
                  setAdded(false);
                }}
                className={`border py-3 text-xs ${
                  s === size ? "border-ink" : "border-line hover:border-ink"
                } ${out ? "cursor-not-allowed text-muted/60 line-through hover:border-line" : ""}`}
              >
                {s}
              </button>
            );
          })}
        </div>
        {stock.status === "low" && (
          <p className="mt-2 text-xs text-accent">Only {stock.left} left in {size}</p>
        )}

        {/* Purchase type */}
        <fieldset className="mt-7 border border-line">
          <legend className="sr-only">Purchase type</legend>
          <label className="flex cursor-pointer items-center gap-3 px-4 py-4 text-xs">
            <input
              type="radio"
              name="plan"
              checked={plan === "one-time"}
              onChange={() => setPlan("one-time")}
              className="accent-ink"
            />
            <span className="flex-1">One-time purchase</span>
            <span>
              <s className="mr-1.5 text-muted">{formatPrice(BASE_PRICE)}</s>
              {formatPrice(SALE_PRICE)}
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 border-t border-line px-4 py-4 text-xs">
            <input
              type="radio"
              name="plan"
              checked={plan === "refill"}
              onChange={() => setPlan("refill")}
              className="mt-0.5 accent-ink"
            />
            <span className="flex-1">
              Refill Plan, every 4 months
              <span className="mt-1 block text-muted">
                Fresh pairs before the old ones wear thin. Skip or cancel anytime.
              </span>
            </span>
            <span className="text-right">
              {formatPrice(packPrice("refill"))}
              <span className="mt-1 block text-[11px] text-accent">Extra {PACK_DISCOUNT.refill * 100}% off</span>
            </span>
          </label>
        </fieldset>

        <div className="mt-4 flex gap-2">
          <button
            onClick={handleAdd}
            disabled={soldOut}
            className="flex flex-1 items-center justify-center gap-2.5 overflow-hidden bg-ink py-4 text-[13px] text-white hover:bg-ink/85 disabled:cursor-not-allowed disabled:bg-muted"
          >
            {!soldOut && <DashingCart play={cartPlay} />}
            {soldOut
              ? `Sold out · back ${stock.backOn}`
              : added
                ? "Added to cart ✓"
                : `Add to cart · ${formatPrice(price)}`}
          </button>
          <button
            onClick={handleToggleWishlist}
            aria-pressed={saved}
            className={`relative flex items-center gap-2 border px-5 text-[13px] transition-colors ${
              saved ? "border-ink" : "border-line hover:border-ink"
            }`}
          >
            <Ripple play={heartPlay} />
            <AnimatedHeart filled={saved} play={heartPlay} />
            {saved ? "Saved" : "Save"}
          </button>
        </div>
        <p role="status" className="mt-3 h-4 text-xs">
          {added && (
            <>
              Added to your cart ·{" "}
              <Link href="/cart" className="link-underline">
                View cart
              </Link>
            </>
          )}
        </p>

        <div className="mt-8 border-t border-line">
          {ACCORDION.map((a) => (
            <details key={a.title} className="group border-b border-line">
              <summary className="flex cursor-pointer list-none items-center justify-between py-4 text-xs">
                {a.title}
                <span className="text-base leading-none transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="pb-5 text-xs leading-relaxed text-ink/75">{a.body}</p>
            </details>
          ))}
        </div>
      </div>
    </>
  );
}
