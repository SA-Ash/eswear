import Link from "next/link";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import CardActions from "@/components/CardActions";
import LiveProductCard from "@/components/LivePrice";
import ReviewsSection from "@/components/ReviewsSection";
import { COLORS, photoFor } from "@/lib/catalog";

const STATS = [
  { value: "99%", label: "RF signal blocked, 900 MHz–3.3 GHz (CSIR-NPL)" },
  { value: "100+", label: "Washes, shielding retained" },
  { value: "Modal", label: "Soft against the skin" },
];

export default function Home() {
  return (
    <>
      {/* Hero. The photo column is narrower (60/40) so the tall photo keeps
          close to its own shape instead of being cropped to a square. */}
      <section className="grid border-b border-line lg:grid-cols-[1.5fr_1fr]">
        <div className="flex flex-col justify-center px-6 py-16 md:px-14 lg:py-24">
          <p className="eyebrow">RF-shielding boxer briefs</p>
          <h1 className="mt-6 max-w-[560px] font-serif text-[clamp(3rem,6.2vw,5.75rem)] leading-[0.95] tracking-[-0.01em]">
            Your phone lives in your pocket. <em className="block">Your briefs should know that.</em>
          </h1>
          <p className="mt-8 max-w-sm text-[15px] leading-relaxed text-ink/80">
            Knitted stainless steel fabric that blocks radio-frequency exposure from the phone you carry all
            day, cut like the best boxer brief you already own.
          </p>
          <div className="mt-8 flex flex-wrap gap-2">
            <Link href="/shop" className="bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85">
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
          label="A phone slipped into a jeans pocket, right against the body"
          src="/photos/hero-phone-pocket.jpg"
          sizes="(min-width: 1024px) 40vw, 100vw"
          className="min-h-[520px] lg:min-h-[720px]"
        />
      </section>

      {/* The Shielded Brief */}
      <section className="mx-auto max-w-[1440px] px-6 py-24 md:px-14">
        <div className="mb-10 flex items-end justify-between">
          <h2 className="font-serif text-5xl">The Shielded Brief</h2>
          <Link href="/shop" className="link-underline text-[13px]">
            View all
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {COLORS.map((c) => (
            <LiveProductCard
              key={c.id}
              slug="shield-boxer-brief"
              href={`/shop/shield-boxer-brief?color=${c.id}`}
              name="Shielded Boxer Brief"
              meta={`${c.name} · 5"`}
              imageLabel={`${c.name} flat-lay`}
              imageSrc={photoFor(c.id)}
              actions={<CardActions slug="shield-boxer-brief" color={c.id} />}
              aspect="aspect-[3/4]"
            />
          ))}
        </div>
      </section>

      {/* The Science */}
      <section id="science" className="grid scroll-mt-20 border-y border-line lg:grid-cols-2">
        <ImagePlaceholder
          label="Close-up of the knitted stainless steel shielding fabric"
          src="/photos/shielding-fabric.jpg"
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="aspect-[4/3]"
        />
        <div className="flex flex-col justify-center px-6 py-16 md:px-14 lg:px-20">
          <p className="eyebrow">The Science</p>
          <h2 className="mt-6 max-w-lg font-serif text-[clamp(2.5rem,4vw,3.75rem)] leading-[1.02]">
            A Faraday layer, knitted in where it matters.
          </h2>
          <p className="mt-8 max-w-md text-[15px] leading-relaxed text-ink/80">
            A knitted stainless steel panel sits between two layers of soft modal across the pouch and front
            pocket line. It reflects radio-frequency energy away from the body and stays soft and breathable.
          </p>
          <a
            href="/reports/npl-shielding-test-report.pdf"
            target="_blank"
            rel="noopener"
            className="link-underline mt-8 self-start text-[13px]"
          >
            Read the lab report
          </a>
        </div>
      </section>

      <ReviewsSection />
    </>
  );
}
