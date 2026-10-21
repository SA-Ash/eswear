import Link from "next/link";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import CardActions from "@/components/CardActions";
import ProductCard from "@/components/ProductCard";
import { BASE_PRICE, COLORS, SALE, SALE_PRICE, formatPrice, photoFor } from "@/lib/catalog";

const STATS = [
  { value: "99%", label: "RF attenuation, 600 MHz–6 GHz" },
  { value: "100+", label: "Washes, shielding retained" },
  { value: "Pima", label: "Cotton against the skin" },
];

export default function Home() {
  return (
    <>
      {/* Hero */}
      <section className="grid border-b border-line lg:grid-cols-2">
        <div className="flex flex-col justify-center px-6 py-16 md:px-14 lg:py-24">
          <p className="eyebrow">RF-shielding boxer briefs</p>
          <h1 className="mt-6 max-w-[560px] font-serif text-[clamp(3rem,6.2vw,5.75rem)] leading-[0.95] tracking-[-0.01em]">
            Your phone lives in your pocket.{" "}
            <em className="block">Your briefs should know that.</em>
          </h1>
          <p className="mt-8 max-w-sm text-[15px] leading-relaxed text-ink/80">
            Silver-woven fabric that blocks radio-frequency exposure from the
            phone you carry all day, cut like the best boxer brief you already
            own.
          </p>
          <div className="mt-8 flex flex-wrap gap-2">
            <Link
              href="/shop"
              className="bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85"
            >
              Shop boxer briefs
            </Link>
            <Link
              href="/science"
              className="border border-ink px-8 py-4 text-[13px] hover:bg-ink hover:text-white"
            >
              How it works
            </Link>
          </div>
          <dl className="mt-12 grid max-w-lg grid-cols-3 gap-6 border-t border-line pt-8">
            {STATS.map((s) => (
              <div key={s.value}>
                <dt className="font-serif text-3xl">{s.value}</dt>
                <dd className="mt-2 text-xs leading-snug text-muted">{s.label}</dd>
              </div>
            ))}
          </dl>
        </div>
        <ImagePlaceholder
          label="Hero: model in boxer brief, natural light"
          className="min-h-[420px] lg:min-h-[720px]"
        />
      </section>

      {/* The Shield Brief */}
      <section className="mx-auto max-w-[1440px] px-6 py-24 md:px-14">
        <div className="mb-10 flex items-end justify-between">
          <h2 className="font-serif text-5xl">The Shield Brief</h2>
          <Link href="/shop" className="link-underline text-[13px]">
            View all
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {COLORS.map((c) => (
            <ProductCard
              key={c.id}
              href={`/products/shield-boxer-brief?color=${c.id}`}
              name="Shield Boxer Brief"
              meta={`${c.name} · 5"`}
              price={formatPrice(SALE_PRICE)}
              mrp={formatPrice(BASE_PRICE)}
              badge={`${SALE.percent}% OFF`}
              imageLabel={`${c.name} flat-lay`}
              imageSrc={photoFor(c.id)}
              actions={<CardActions slug="shield-boxer-brief" color={c.id} />}
              aspect="aspect-[3/4]"
            />
          ))}
        </div>
      </section>

      {/* The Science */}
      <section
        id="science"
        className="grid scroll-mt-20 border-y border-line lg:grid-cols-2"
      >
        <ImagePlaceholder
          label="Macro: silver-fiber weave"
          className="min-h-[360px] lg:min-h-[640px]"
        />
        <div className="flex flex-col justify-center px-6 py-16 md:px-14 lg:px-20">
          <p className="eyebrow">The Science</p>
          <h2 className="mt-6 max-w-lg font-serif text-[clamp(2.5rem,4vw,3.75rem)] leading-[1.02]">
            A Faraday layer, woven in where it matters.
          </h2>
          <p className="mt-8 max-w-md text-[15px] leading-relaxed text-ink/80">
            A silver-plated polyamide panel sits between two layers of Pima
            cotton across the pouch and front pocket line. It reflects
            radio-frequency energy away from the body and stays soft and
            breathable.
          </p>
          <Link href="/science#lab-results" className="link-underline mt-8 self-start text-[13px]">
            Read the lab report
          </Link>
        </div>
      </section>

      {/* Testimonial */}
      <section id="reviews" className="scroll-mt-20 px-6 py-32 text-center md:px-14">
        <blockquote className="mx-auto max-w-3xl font-serif text-[clamp(1.75rem,3.2vw,2.75rem)] leading-tight">
          “I didn&apos;t expect to notice anything except the fit. The fit is
          why I reordered.”
        </blockquote>
        <p className="mt-8 text-xs text-muted">Daniel R., Refill Plan member</p>
      </section>
    </>
  );
}
