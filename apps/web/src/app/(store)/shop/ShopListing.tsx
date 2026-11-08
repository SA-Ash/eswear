"use client";

import { REFILL_ENABLED } from "@/lib/features";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import CardActions from "@/components/CardActions";
import { cardPrice, useStylePrices } from "@/lib/live";
import CardSizes from "@/components/CardSizes";
import ProductCard from "@/components/ProductCard";
import {
  COLORS,
  INSEAMS,
  POPULARITY,
  SIZES,
  getColor,
  getStyle,
  packColorNames,
  packColorsFor,
  photoFor,
  type Pack,
  type Size,
} from "@/lib/catalog";

const PACKS: { id: Pack; label: string; detail: string; badge?: string }[] = [
  { id: "single", label: "Single", detail: "1 piece" },
  { id: "3-pack", label: "3-pack", detail: "One of each colour · extra 10% off", badge: "Best value" },
  // Refill Plan: switched off for now (lib/features.ts).
  ...(REFILL_ENABLED
    ? [{ id: "refill" as const, label: "Refill Plan", detail: "Fresh pieces on a schedule · 15% off" }]
    : []),
];

const SORTS = [
  { id: "popular", label: "Most popular" },
  // Inseam sorts only make sense with more than one length on sale.
  ...(INSEAMS.length > 1
    ? [
        { id: "inseam-asc", label: "Inseam: short to long" },
        { id: "inseam-desc", label: "Inseam: long to short" },
      ]
    : []),
];

function chipClass(active: boolean) {
  return `border px-2.5 py-1.5 text-xs transition-colors ${
    active ? "border-ink bg-ink text-white" : "border-line hover:border-ink"
  }`;
}

export default function ShopListing() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const list = (key: string) => params.get(key)?.split(",").filter(Boolean) ?? [];
  const inseams = list("inseam");
  const colors = list("color");
  const sizes = list("size");
  const pack = (params.get("pack") as Pack) || "single";
  const sort = params.get("sort") || "popular";
  const query = params.get("q")?.trim().toLowerCase() ?? "";

  function update(key: string, value: string | null) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}?${next}`, { scroll: false });
  }

  function toggle(key: string, current: string[], value: string) {
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    update(key, next.join(",") || null);
  }

  let products = POPULARITY.map(([slug, color]) => ({
    style: getStyle(slug)!,
    color: getColor(color)!,
  })).filter(
    (p) =>
      (!inseams.length || inseams.includes(String(p.style.inseam))) &&
      (!colors.length || colors.includes(p.color.id)) &&
      (!query ||
        query
          .split(/\s+/)
          .every((w) =>
            `${p.style.name} ${p.color.name} ${p.style.inseam}" inseam`.toLowerCase().includes(w),
          )),
  );
  if (sort !== "popular") {
    const dir = sort === "inseam-asc" ? 1 : -1;
    products = [...products].sort((a, b) => (a.style.inseam - b.style.inseam) * dir);
  }

  const isPack = pack === "3-pack";
  // A 3-pack is one of each colour: one card per style, and the colour filter doesn't apply.
  const packs = [...new Set(POPULARITY.map(([slug]) => slug))]
    .map((slug) => getStyle(slug)!)
    .filter(
      (s) =>
        (!inseams.length || inseams.includes(String(s.inseam))) &&
        (!query ||
          query
            .split(/\s+/)
            .every((w) => `${s.name} 3-pack ${packColorNames(s.slug)} ${s.inseam}" inseam`.toLowerCase().includes(w))),
    );

  const pricesFor = useStylePrices();
  const hasFilters = inseams.length || colors.length || sizes.length || query;

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4 text-[13px]">
        <p className="text-ink/80">
          {query
            ? `${products.length} ${products.length === 1 ? "result" : "results"} for “${params.get("q")}”`
            : INSEAMS.length > 1
              ? "Three inseams, four colors. Every piece is shielded."
              : `${COLORS.length} colours, sizes ${SIZES[0]} to ${SIZES[SIZES.length - 1]}. Every piece is shielded.`}
        </p>
        <label className="flex items-center gap-1 text-muted">
          Sort:
          <select
            value={sort}
            onChange={(e) => update("sort", e.target.value === "popular" ? null : e.target.value)}
            className="cursor-pointer bg-transparent text-ink focus:outline-none"
          >
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Pack: up front and big, so the 3-pack saving is hard to miss. */}
      <div
        role="group"
        aria-label="Pack"
        className={`mt-6 grid gap-3 ${PACKS.length > 2 ? "sm:grid-cols-3" : "grid-cols-2"} md:max-w-2xl`}
      >
        {PACKS.map((p) => {
          const active = pack === p.id;
          return (
            <button
              key={p.id}
              aria-pressed={active}
              onClick={() => update("pack", p.id === "single" ? null : p.id)}
              className={`relative border-2 px-4 py-4 text-left transition-colors ${
                active ? "border-ink bg-ink text-white" : "border-line bg-bg hover:border-ink"
              }`}
            >
              {p.badge && (
                <span className="absolute -top-2.5 right-3 bg-accent px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-white">
                  {p.badge}
                </span>
              )}
              <span className="block font-serif text-2xl leading-none">{p.label}</span>
              <span className={`mt-2 block text-xs ${active ? "text-white/80" : "text-muted"}`}>
                {p.detail}
              </span>
            </button>
          );
        })}
      </div>
      {isPack && (
        <p className="mt-3 text-xs text-muted md:max-w-2xl">
          Every 3-pack has one pair of each colour. Don&apos;t want one of them?{" "}
          <button onClick={() => update("pack", null)} className="link-underline text-ink">
            Pick singles
          </button>{" "}
          and add just the colours you like.
        </p>
      )}

      <div className="mt-6 grid gap-10 md:grid-cols-[200px_1fr] lg:gap-8">
        <aside className="space-y-8 border-t border-ink/70 pt-4">
          {/* Only one length is on sale now: no inseam filter until there are more. */}
          {INSEAMS.length > 1 && (
            <div>
              <p className="eyebrow !text-muted">Inseam</p>
              <div className="mt-3 flex gap-1.5">
                {INSEAMS.map((i) => (
                  <button
                    key={i}
                    aria-pressed={inseams.includes(String(i))}
                    onClick={() => toggle("inseam", inseams, String(i))}
                    className={chipClass(inseams.includes(String(i)))}
                  >
                    {i}&quot;
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* A 3-pack has every colour: no colour filter. */}
          {!isPack && (
            <div>
              <p className="eyebrow !text-muted">Color</p>
              <div className="mt-3 flex gap-2">
                {COLORS.map((c) => {
                  const active = colors.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      aria-label={c.name}
                      aria-pressed={active}
                      title={c.name}
                      onClick={() => toggle("color", colors, c.id)}
                      className={`h-5 w-5 rounded-full ring-offset-2 ring-offset-bg transition ${
                        active ? "ring-1 ring-ink" : "hover:ring-1 hover:ring-line"
                      }`}
                      style={{ background: c.hex }}
                    />
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <p className="eyebrow !text-muted">Size</p>
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {SIZES.map((s) => (
                <button
                  key={s}
                  aria-pressed={sizes.includes(s)}
                  onClick={() => toggle("size", sizes, s)}
                  className={`border py-1.5 text-xs transition-colors ${
                    sizes.includes(s) ? "border-ink" : "border-line hover:border-ink"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {hasFilters ? (
            <button
              onClick={() => router.replace(pathname, { scroll: false })}
              className="link-underline text-xs text-muted hover:text-ink"
            >
              Clear filters
            </button>
          ) : null}
        </aside>

        <div>
          {(isPack ? packs.length === 0 : products.length === 0) ? (
            <p className="py-20 text-center text-sm text-muted">Nothing matches those filters.</p>
          ) : isPack ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-10 lg:grid-cols-3">
              {packs.map((style) => {
                const label = cardPrice(pricesFor(style.slug), pack);
                const colorIds = packColorsFor(style.slug);
                const q = new URLSearchParams({ pack: "3-pack" });
                if (sizes.length === 1) q.set("size", sizes[0]);
                return (
                  <ProductCard
                    key={`${style.slug}-3pack`}
                    href={`/shop/${style.slug}?${q}`}
                    name={`${style.name} · 3-pack`}
                    meta={`${packColorNames(style.slug)} · one of each`}
                    price={label.price}
                    mrp={label.mrp}
                    badge={label.badge}
                    imageLabel={`${style.name} 3-pack: ${packColorNames(style.slug)}`}
                    imageSrc="/products/packaging.jpg"
                    extra={<CardSizes slug={style.slug} color={colorIds[0]!} colors={colorIds} />}
                    actions={
                      <CardActions
                        slug={style.slug}
                        color={colorIds[0]!}
                        size={sizes.length === 1 ? (sizes[0] as Size) : undefined}
                        pack={pack}
                      />
                    }
                  />
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-4 gap-y-10 lg:grid-cols-3">
              {products.map(({ style, color }) => {
                const label = cardPrice(pricesFor(style.slug), pack);
                const q = new URLSearchParams({ color: color.id });
                if (pack === "refill") q.set("plan", "refill");
                if (sizes.length === 1) q.set("size", sizes[0]);
                return (
                  <ProductCard
                    key={`${style.slug}-${color.id}`}
                    href={`/shop/${style.slug}?${q}`}
                    name={style.name}
                    meta={`${color.name} · ${style.inseam}" inseam`}
                    price={label.price}
                    mrp={label.mrp}
                    badge={label.badge}
                    imageLabel={`${color.name} ${style.name.replace("Shielded ", "").toLowerCase()}`}
                    imageSrc={photoFor(color.id, style.slug)}
                    extra={<CardSizes slug={style.slug} color={color.id} />}
                    actions={
                      <CardActions
                        slug={style.slug}
                        color={color.id}
                        size={sizes.length === 1 ? (sizes[0] as Size) : undefined}
                        pack={pack}
                      />
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
