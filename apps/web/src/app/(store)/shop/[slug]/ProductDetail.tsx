"use client";

import { REFILL_ENABLED } from "@/lib/features";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  INSEAMS,
  colorsFor,
  isFamilyStyle,
  SIZES,
  cartLineFor,
  formatPrice,
  galleryFor,
  getColor,
  getStyleByInseam,
  packColorNames,
  packColorsFor,
  type ColorId,
  type Size,
  type LiveProduct,
  type Style,
} from "@/lib/catalog";
import { saleBadge, usePrices, useSizes, useStock } from "@/lib/live";
import { useReviewSummary } from "@/lib/reviews";
import { addToCart, toggleWishlist, useWishlist } from "@/lib/store";
import SaleBadge from "@/components/SaleBadge";
import ProductGallery from "./ProductGallery";
import SizeGuide from "./SizeGuide";
import { AnimatedHeart, DashingCart, Ripple, useReplay } from "@/components/ActionIcons";

type Plan = "one-time" | "refill";

const ACCORDION = [
  {
    title: "How the shielding works",
    body: "A knitted stainless steel panel sits between two layers of soft modal across the pouch and front pocket line. Stainless steel is conductive, so the panel reflects radio-frequency energy from your phone away from the body — about 99% attenuation from 600 MHz to 6 GHz in independent lab tests.",
  },
  {
    title: "Fabric & care",
    body: "Outer: 90% modal, 10% elastane. Shielded panel: knitted stainless steel mesh. Machine wash cold in the mesh wash bag, tumble dry low. No bleach or fabric softener — they coat the steel fibres. Shielding is tested to 100+ washes.",
  },
  {
    title: "Fit & sizing",
    body: "True to size with a close, non-compressive fit. If you're between sizes, size up. S 28–30\", M 30–32\", L 32–34\", XL 34–36\", XXL 36–38\" waist.",
  },
  {
    title: "Shipping & returns",
    body: "Free delivery on every order across India. For hygiene reasons we can't take back or exchange underwear once it's delivered. If your order arrives damaged, write to us within 48 hours of delivery with photos and we'll replace it.",
  },
];

export default function ProductDetail({ style, product }: { style: Style; product: LiveProduct | null }) {
  // This product's colours and info sections (admin portal), else the built-in ones.
  const COLORS = colorsFor(style.slug);
  const accordion = product?.accordions.length ? product.accordions : ACCORDION;
  const showInseams = isFamilyStyle(style.slug) && INSEAMS.length > 1;
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // The URL is the source of truth for the colour, so the link, the photo and
  // the swatch always agree (shop cards, back/forward, shared links).
  const colorId: ColorId = COLORS.find((c) => c.id === params.get("color"))?.id ?? COLORS[0]?.id ?? "black";
  const [size, setSize] = useState<Size>(
    () => SIZES.find((s) => s === params.get("size")) ?? "M",
  );
  const [plan, setPlan] = useState<Plan>(
    REFILL_ENABLED && params.get("plan") === "refill" ? "refill" : "one-time",
  );
  // 3-pack: one pair of each colour in the chosen size (the swatches then only change the photos).
  const [pack, setPack] = useState<"single" | "3-pack">(params.get("pack") === "3-pack" ? "3-pack" : "single");
  const isPack = pack === "3-pack";
  const [added, setAdded] = useState(false);
  const wishlist = useWishlist();
  const rating = useReviewSummary(style.slug);

  const color = getColor(colorId)!;
  const getStock = useStock(style.slug);
  // From the API (only the sizes this product comes in), else the launch sizes.
  const sizes = useSizes(style.slug);
  const prices = usePrices(style.slug);
  const badge = saleBadge(prices);
  const packColors = packColorsFor(style.slug);
  // For a 3-pack, a size is only as available as its scarcest colour.
  const stockFor = (s: Size) => {
    if (!isPack) return getStock(colorId, s);
    const all = packColors.map((c) => getStock(c, s));
    return all.find((x) => x.status === "out") ?? all.find((x) => x.status === "low") ?? all[0]!;
  };
  const stock = stockFor(size);
  const soldOut = stock.status === "out";
  const price = isPack ? prices.pack3 : plan === "refill" ? prices.refill1 : prices.single;
  const saved = wishlist.some(
    (w) => w.slug === style.slug && w.color === colorId && w.size === size,
  );

  function selectColor(id: ColorId) {
    const next = new URLSearchParams(params);
    next.set("color", id);
    router.replace(`${pathname}?${next}`, { scroll: false });
    // Keep the chosen size only if it's available in the new color
    if (!isPack && getStock(id, size).status === "out") setSize("M");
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
    void toggleWishlist({ slug: style.slug, color: colorId, size });
  }

  function handleAdd() {
    if (soldOut) return;
    playCart();
    // Show "Added" at once; undo it if the cart refuses (e.g. sold out meanwhile).
    setAdded(true);
    const kind = isPack ? "3-pack" : plan === "refill" ? "refill" : "single";
    void addToCart(cartLineFor(style.slug, colorId, size, kind)).then(
      (ok) => !ok && setAdded(false),
    );
  }

  return (
    <>
      <ProductGallery images={galleryFor(colorId, style.slug)} />
      <div className="lg:max-w-[460px] lg:pt-4">
        <nav className="text-xs text-muted">
          <Link href="/shop" className="hover:text-ink">Shop</Link> /{" "}
          <Link href="/shop" className="hover:text-ink">Boxer Briefs</Link>
        </nav>
        <h1 className="mt-5 font-serif text-[clamp(2.5rem,4vw,3.25rem)] leading-none">
          {style.name}
        </h1>
        <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-xl">{formatPrice(prices.single)}</span>
          {prices.single < prices.mrp && <s className="text-sm text-muted">{formatPrice(prices.mrp)}</s>}
          {badge && <SaleBadge>{badge}</SaleBadge>}
        </div>
        <p className="mt-2 text-xs">
          {prices.single < prices.mrp && <span className="text-success">You save {formatPrice(prices.mrp - prices.single)}</span>}
          <span className="text-muted">
            {"  "}MRP incl. of all taxes ·{" "}
            <Link href="/reviews" className="hover:text-ink hover:underline">
              {rating?.count
                ? `★ ${rating.avg.toFixed(1)} · ${rating.count} ${rating.count === 1 ? "review" : "reviews"}`
                : rating
                  ? "No reviews yet"
                  : "Reviews"}
            </Link>
          </span>
        </p>
        <p className="mt-6 text-[14px] leading-relaxed text-ink/80">{style.description}</p>

        {/* Color */}
        {/* How many: one pair, or a 3-pack with one pair of each colour. */}
        <div role="group" aria-label="Pack" className="mt-6 grid grid-cols-2 gap-2">
          {(
            [
              ["single", "1 pair", prices.single, "Choose your colour"],
              ["3-pack", "3-pack", prices.pack3, `One of each colour · extra ${prices.planPercent.pack3}% off`],
            ] as const
          ).map(([id, label, amount, hint]) => (
            <button
              key={id}
              aria-pressed={pack === id}
              onClick={() => {
                setPack(id);
                setAdded(false);
                if (id === "3-pack") setPlan("one-time");
              }}
              className={`border px-4 py-3 text-left text-xs transition-colors ${
                pack === id ? "border-ink bg-ink text-white" : "border-line hover:border-ink"
              }`}
            >
              <span className="flex justify-between gap-2">
                <span>{label}</span>
                <span>{formatPrice(amount)}</span>
              </span>
              <span className={`mt-1 block text-[11px] ${pack === id ? "text-white/70" : "text-muted"}`}>{hint}</span>
            </button>
          ))}
        </div>
        {isPack && (
          <p className="mt-2 text-[11px] text-muted">
            Don&apos;t want one of the colours? Choose 1 pair and add just the ones you like.
          </p>
        )}

        <p className="mt-6 text-xs">
          {isPack ? (
            <>
              <span className="text-muted">In the pack:</span> {packColorNames(style.slug)}
            </>
          ) : (
            <>
              <span className="text-muted">Color:</span> {color.name}
            </>
          )}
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
          {(showInseams ? INSEAMS : [style.inseam]).map((i) => {
            const active = i === style.inseam;
            const target = active ? style : getStyleByInseam(i);
            return (
              <Link
                key={i}
                href={`/shop/${target.slug}?color=${colorId}&size=${size}${
                  plan === "refill" ? "&plan=refill" : ""
                }${isPack ? "&pack=3-pack" : ""}`}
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
            isAvailable={(s) => stockFor(s).status !== "out"}
            onSelect={(s) => {
              setSize(s);
              setAdded(false);
            }}
          />
        </div>
        <div className="mt-3 grid grid-cols-5 gap-2">
          {sizes.map((s) => {
            const out = stockFor(s).status === "out";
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

        {/* Purchase type: one-time vs Refill Plan. Refill is switched off for now (lib/features.ts). */}
        {REFILL_ENABLED && !isPack && (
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
                {prices.single < prices.mrp && <s className="mr-1.5 text-muted">{formatPrice(prices.mrp)}</s>}
                {formatPrice(prices.single)}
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
                {formatPrice(prices.refill1)}
                <span className="mt-1 block text-[11px] text-accent">Extra {prices.planPercent.refill}% off</span>
              </span>
            </label>
          </fieldset>
        )}

        <div className="mt-4 flex gap-2">
          <button
            onClick={handleAdd}
            disabled={soldOut}
            className="flex flex-1 items-center justify-center gap-2.5 overflow-hidden bg-ink py-4 text-[13px] text-white hover:bg-ink/85 disabled:cursor-not-allowed disabled:bg-muted"
          >
            {!soldOut && <DashingCart play={cartPlay} />}
            {soldOut
              ? stock.backOn && stock.backOn !== "soon"
                ? `Sold out · back ${stock.backOn}`
                : "Sold out in this size"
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
          {accordion.map((a) => (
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
