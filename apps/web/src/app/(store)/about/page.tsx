import type { Metadata } from "next";
import { REFILL_ENABLED } from "@/lib/features";
import Image from "next/image";
import Link from "next/link";

export const metadata: Metadata = { title: "About | Eswear" };

const PILLARS = [
  {
    n: "01",
    label: "The product",
    title: "One brief, done properly",
    body: "One brief in three colours and five sizes, S to XXL. A shielded stainless steel layer across the front panel, soft modal everywhere else.",
  },
  {
    n: "02",
    label: "The standard",
    title: "Tested, not claimed",
    body: "The fabric's shielding is measured by CSIR-National Physical Laboratory, New Delhi. The report is public.",
  },
  {
    n: "03",
    label: "The promise",
    title: "New, sealed, yours",
    body: "Every pair ships new and sealed. Arrived damaged? Tell us within 48 hours and we'll replace it.",
  },
];

// Numbered like the diagram (photos/three-layers-diagram.jpg), top to bottom.
const LAYERS = [
  { name: "Outer · Modal", body: "The soft side you see and feel: 90% modal, 10% elastane." },
  {
    name: "Core · Stainless steel mesh",
    body: "Fine steel fibres knitted into a flexible mesh that reflects radio-frequency energy away from the body.",
  },
  {
    name: "Inner · Modal lining",
    body: "Keeps the steel off your skin. Soft and breathable against the body.",
  },
];

const FOUNDER_BIO = [
  "Mohan Nune, Founder and Promoter of eShieldz Healthcare Technologies Pvt. Ltd., is an Electronics and Communications Engineer with over 20 years of professional experience in technology, engineering, product development, and business operations. His career includes leadership and technical roles with globally recognized multinational corporations, including Oracle Corporation and Seagate Technology, where he gained extensive experience in managing large-scale technology solutions and working with international teams.",
  "Mohan spent approximately 8 years in the United States, building expertise in advanced technologies, innovation management, and global business practices. Motivated by a desire to create impactful products and contribute to India's innovation ecosystem, he made the strategic decision to leave a successful career in the USA and return to India to establish eShieldz Healthcare.",
  "Leveraging his strong technical foundation, international exposure, and entrepreneurial vision, Mohan has successfully transformed eShieldz from an idea into an emerging healthcare technology company. He leads the organization's strategy, product development, business growth, partnerships, and innovation initiatives. His focus is on creating scalable, science-driven healthcare solutions that improve consumer well-being while building a globally recognized Indian technology brand.",
];

const FOUNDER_STATS = [
  { value: "20+ yrs", label: "Technology & engineering" },
  { value: "2 MNCs", label: "Oracle, Seagate · leadership & technical roles" },
  { value: "8 yrs", label: "In the United States" },
];

const TIMELINE = [
  { year: "2023", title: "The idea", body: "First shielding fabric samples sourced and tested." },
  { year: "2024", title: "The fabric", body: "Three-layer panel with a stainless steel core finalised." },
  // Refill Plan is switched off for now (lib/features.ts).
  {
    year: "2025",
    title: "The launch",
    body: REFILL_ENABLED
      ? "Shielded Boxer Brief and the Refill Plan go live."
      : "The Shielded Boxer Brief goes live.",
  },
  { year: "2026", title: "Today", body: "Growing from Hyderabad under eShieldz Healthcare Technologies." },
];

export default function AboutPage() {
  return (
    <>
      {/* Intro */}
      <section className="mx-auto max-w-[1440px] px-6 pb-14 pt-20 md:px-14 lg:pt-24">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-end">
          <div>
            <p className="eyebrow">About Eswear</p>
            <h1 className="mt-5 max-w-[620px] font-serif text-[clamp(3rem,6.5vw,5.5rem)] leading-[0.95] tracking-[-0.01em]">
              Made for the pocket you never think about.
            </h1>
          </div>
          <p className="max-w-[520px] text-[15px] leading-relaxed text-ink/80 lg:pb-2">
            Eswear makes one thing: a boxer brief that blocks phone radiation without feeling any different
            from the best pair you already own. We started with the fabric and designed the brief around it.
          </p>
        </div>

        {/* The three layers of the shielded panel, numbered like the diagram. */}
        <div className="mt-14 grid overflow-hidden bg-[#101820] text-white md:grid-cols-2">
          {/* Same 3:4 shape as the photo, so nothing is cropped off; the padding keeps
              the white layer numbers on the dark panel, away from the page edge. */}
          <div className="p-6 md:p-10">
            <div className="relative aspect-[3/4]">
              <Image
                src="/photos/three-layers-diagram.jpg"
                alt="The three layers of the shielded panel: modal outer, stainless steel mesh, modal lining"
                fill
                preload
                sizes="(min-width: 768px) 50vw, 100vw"
                className="object-cover"
              />
            </div>
          </div>
          <div className="flex flex-col justify-center px-6 pb-12 md:px-12 md:py-12 lg:px-16">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/60">
              Inside the panel
            </p>
            <h2 className="mt-4 font-serif text-[clamp(2rem,3.2vw,3rem)] leading-[1.05]">
              Three layers, one job.
            </h2>
            <ol className="mt-10 space-y-7">
              {LAYERS.map((l, i) => (
                <li key={l.name} className="flex gap-5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white font-mono text-sm text-[#101820]">
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-serif text-xl">{l.name}</p>
                    <p className="mt-1 text-sm leading-relaxed text-white/70">{l.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="mt-16 grid gap-10 md:grid-cols-3 md:gap-4">
          {PILLARS.map((p) => (
            <div key={p.n} className="border-t border-ink/70 pt-4">
              <p className="eyebrow !text-muted">
                {p.n} · {p.label}
              </p>
              <h2 className="mt-5 font-serif text-3xl">{p.title}</h2>
              <p className="mt-3 max-w-sm text-xs leading-relaxed text-ink/80">{p.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Founder */}
      <section className="mt-10 grid border-y border-line lg:grid-cols-[1fr_1.2fr]">
        {/* Full-length photo on black: shown whole (contain) on a matching black panel. */}
        <div className="relative min-h-[520px] bg-black">
          <Image
            src="/photos/founder-mohan-nune.jpg"
            alt="Mohan Nune, founder of eShieldz Healthcare Technologies"
            fill
            sizes="(min-width: 1024px) 45vw, 100vw"
            className="object-contain object-bottom"
          />
        </div>
        <div className="bg-surface/60 px-6 py-16 md:px-14 lg:px-12">
          <p className="eyebrow">The founder</p>
          <h2 className="mt-4 font-serif text-[clamp(2.5rem,4vw,3.5rem)] leading-none">Mohan Nune</h2>
          <p className="mt-3 text-xs text-muted">
            Founder and Promoter, eShieldz Healthcare Technologies Pvt. Ltd.
          </p>
          <div className="mt-6 max-w-[620px] space-y-4 text-[13px] leading-relaxed text-ink/80">
            {FOUNDER_BIO.map((para) => (
              <p key={para.slice(0, 24)}>{para}</p>
            ))}
          </div>

          <dl className="mt-8 grid max-w-[620px] border-y border-line sm:grid-cols-3">
            {FOUNDER_STATS.map((s) => (
              <div
                key={s.value}
                className="border-t border-line py-5 first:border-t-0 sm:border-l sm:border-t-0 sm:px-4 sm:first:border-l-0 sm:first:pl-0"
              >
                <dt className="font-serif text-3xl">{s.value}</dt>
                <dd className="mt-2 text-[11px] leading-snug text-muted">{s.label}</dd>
              </div>
            ))}
          </dl>

          <blockquote className="mt-8 max-w-[620px] border-l-2 border-accent pl-4 text-[13px] leading-relaxed">
            Under his leadership, eShieldz Healthcare is positioning itself as a pioneering company in
            preventive healthcare, wellness technology, and RF radiation protection, with the ambition of
            becoming a trusted global brand delivering long-term value to consumers, partners, and investors.
          </blockquote>
        </div>
      </section>

      {/* Timeline */}
      <section className="mx-auto max-w-[1440px] px-6 py-24 md:px-14">
        <h2 className="font-serif text-[clamp(2.5rem,4.5vw,3.5rem)] leading-none">How we got here</h2>
        <ol className="mt-10 grid border-t border-ink/70 sm:grid-cols-2 lg:grid-cols-4">
          {TIMELINE.map((t) => (
            <li
              key={t.year}
              className="border-b border-line py-5 sm:border-b-0 sm:pr-6 lg:border-l lg:px-4 lg:first:border-l-0 lg:first:pl-0"
            >
              <p className="font-mono text-[10px] text-accent">{t.year}</p>
              <h3 className="mt-2 text-[13px] font-medium">{t.title}</h3>
              <p className="mt-3 text-xs leading-relaxed text-ink/75">{t.body}</p>
            </li>
          ))}
        </ol>

        <div className="mt-20 grid gap-4 md:grid-cols-2">
          <Link href="/science" className="group border border-ink p-7 transition-colors hover:bg-white/60">
            <h3 className="font-serif text-3xl">How the shielded panel works</h3>
            <p className="mt-3 text-xs text-ink/75">Layers, lab results and the research.</p>
            <span className="link-underline mt-5 inline-block text-xs">Read The Science</span>
          </Link>
          <Link href="/contact" className="group bg-ink p-7 text-white transition-colors hover:bg-ink/90">
            <h3 className="font-serif text-3xl">Questions for us?</h3>
            <p className="mt-3 text-xs text-white/70">We reply within one business day.</p>
            <span className="link-underline mt-5 inline-block text-xs">Contact us</span>
          </Link>
        </div>
      </section>
    </>
  );
}
