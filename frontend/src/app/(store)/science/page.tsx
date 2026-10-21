import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import ShieldLayers from "./ShieldLayers";

export const metadata: Metadata = { title: "The Science | Eswear" };

const STATS = [
  { value: "99%", label: "Average RF attenuation in lab testing" },
  { value: "5 bands", label: "2G, 3G, 4G LTE, 5G and Wi-Fi · 600 MHz–6 GHz" },
  { value: "100+", label: "Washes with shielding retained" },
  { value: "ASTM D4935", label: "Independent test standard" },
];

const PROBLEM = [
  { value: "4–5 h", label: "Average daily screen time; the rest of the day the phone sits in a pocket" },
  { value: "0 mm", label: "Distance between a pocketed phone and the body" },
  { value: "24/7", label: "Background signalling to towers, even on standby" },
  { value: "1 bar", label: "Weak signal makes the phone transmit at higher power" },
];

// Share of RF signal passing through the fabric. Placeholder figures until the lab report is in.
const COMPARISON = [
  {
    title: "Regular cotton brief",
    tag: "Reference",
    highlight: false,
    rows: [
      { band: "LTE 700 MHz", pass: 98 },
      { band: "4G 1.9 GHz", pass: 97 },
      { band: "5G 3.5 GHz", pass: 96 },
    ],
  },
  {
    title: "Eswear Shield Brief",
    tag: "Shield zone",
    highlight: true,
    rows: [
      { band: "LTE 700 MHz", pass: 0.01 },
      { band: "4G 1.9 GHz", pass: 0.02 },
      { band: "5G 3.5 GHz", pass: 0.08 },
    ],
  },
];

const RESULTS = [
  { band: "700 MHz · LTE", attenuation: "−42 dB", blocked: "99.99%" },
  { band: "1.9 GHz · 4G", attenuation: "−38 dB", blocked: "99.98%" },
  { band: "2.4 GHz · Wi-Fi", attenuation: "−35 dB", blocked: "99.97%" },
  { band: "3.5 GHz · 5G", attenuation: "−31 dB", blocked: "99.92%" },
  { band: "5.8 GHz · Wi-Fi", attenuation: "−27 dB", blocked: "99.80%" },
];

const CERTIFICATIONS = ["ASTM D4935", "OEKO-TEX® 100", "100-wash tested"];

const SOURCES = [
  {
    source: "WHO · IARC",
    title: "Classification of RF electromagnetic fields",
    href: "https://www.iarc.who.int/wp-content/uploads/2018/07/pr208_E.pdf",
  },
  {
    source: "FCC",
    title: "Specific Absorption Rate (SAR) for cell phones",
    href: "https://www.fcc.gov/general/specific-absorption-rate-sar-cellular-telephones",
  },
  {
    source: "Peer-reviewed",
    title: "Mobile phone carrying position and exposure studies",
    href: "https://pubmed.ncbi.nlm.nih.gov/?term=mobile+phone+carrying+position+RF+exposure",
  },
];

const FAQ = [
  {
    q: "Does it affect my phone signal?",
    a: "No. The shield sits between your phone and your body, not around the phone. Signal to the tower is unaffected.",
  },
  {
    q: "Does the shielding wash out?",
    a: "No. The steel fibers are knitted into the mesh, not printed or coated on. Lab tests show shielding retained after 100+ washes. Wash cold and use the mesh wash bag to protect the panel.",
  },
  {
    q: "Is the steel layer safe against the skin?",
    a: "The steel layer never touches you — it sits between the Pima cotton outer and a brushed cotton lining. The fabric is OEKO-TEX® Standard 100 certified.",
  },
  {
    q: "Why only the front panel?",
    a: "That's where your phone sits. Shielding the whole garment would make it warmer and stiffer without adding meaningful protection, so the rest stays plain, breathable cotton.",
  },
];

function Eyebrow({ n, label, light }: { n: string; label: string; light?: boolean }) {
  return (
    <p className={`eyebrow ${light ? "!text-[#e0a37f]" : ""}`}>
      {n} · {label}
    </p>
  );
}

export default function SciencePage() {
  return (
    <>
      {/* Hero */}
      <section className="mx-auto max-w-[1440px] px-6 pb-16 pt-20 text-center md:px-14 lg:pt-28">
        <p className="eyebrow">The Science</p>
        <h1 className="mx-auto mt-6 max-w-[900px] font-serif text-[clamp(3rem,7vw,6rem)] leading-[0.95] tracking-[-0.01em]">
          Your phone is always <br className="hidden sm:block" />
          on. <em>So is our shield.</em>
        </h1>
        <p className="mx-auto mt-8 max-w-[480px] text-[15px] leading-relaxed text-ink/80">
          Every Eswear brief carries a three-layer panel with a stainless steel core, built to reflect the
          radio-frequency energy your phone sends out while it sits in your pocket.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          <Link href="/shop" className="bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85">
            Shop boxer briefs
          </Link>
          <Link
            href="#lab-results"
            className="border border-ink px-8 py-4 text-[13px] hover:bg-ink hover:text-white"
          >
            Download lab report
          </Link>
        </div>

        <dl className="mt-20 grid border-y border-line text-left sm:grid-cols-2 lg:grid-cols-4">
          {STATS.map((s) => (
            <div
              key={s.value}
              className="border-t border-line py-8 first:border-t-0 sm:[&:nth-child(2)]:border-t-0 lg:border-l lg:border-t-0 lg:pl-6 lg:first:border-l-0 lg:first:pl-0"
            >
              <dt className="font-serif text-[clamp(2.25rem,3.5vw,3rem)] leading-none">{s.value}</dt>
              <dd className="mt-3 max-w-[220px] text-xs leading-snug text-muted">{s.label}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* 01 · The problem */}
      <section className="mx-auto grid max-w-[1440px] gap-12 px-6 pb-24 pt-12 md:px-14 lg:grid-cols-2">
        <div>
          <Eyebrow n="01" label="The problem" />
          <h2 className="mt-4 max-w-[560px] font-serif text-[clamp(2.5rem,4.5vw,3.75rem)] leading-[1.02]">
            The pocket is the closest your phone gets to you all day.
          </h2>
          <p className="mt-8 max-w-[540px] text-[13px] leading-relaxed text-ink/80">
            Phones constantly check in with cell towers and Wi-Fi, even when idle. Manufacturers test their
            exposure limits with the phone held some distance from the body, yet most men carry theirs in a
            front trouser pocket with only a thin layer of cotton between the device and the groin.
          </p>
        </div>
        <dl className="grid self-start border-l border-t border-line sm:grid-cols-2">
          {PROBLEM.map((p) => (
            <div key={p.value} className="border-b border-r border-line bg-white/40 p-7">
              <dt className="font-serif text-[clamp(2.25rem,3.5vw,3rem)] leading-none">{p.value}</dt>
              <dd className="mt-3 max-w-[220px] text-xs leading-snug text-muted">{p.label}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* 02 · How it works */}
      <section className="bg-[#1c1c1a] text-white">
        <div className="mx-auto max-w-[1440px] px-6 py-20 md:px-14 lg:py-24">
          <div className="grid gap-8 lg:grid-cols-2">
            <div>
              <Eyebrow n="02" label="How it works" light />
              <h2 className="mt-4 font-serif text-[clamp(2.5rem,4.5vw,3.75rem)] leading-none">
                Three layers. One job.
              </h2>
            </div>
            <p className="max-w-[520px] text-[13px] leading-relaxed text-white/75">
              The shield works on the Faraday principle: a conductive surface reflects electromagnetic waves
              instead of letting them pass. We place it only across the pouch and front pocket zone, so the
              rest of the brief stays plain, breathable cotton.
            </p>
          </div>
          <ShieldLayers />
        </div>
      </section>

      {/* 03 · With vs without */}
      <section className="mx-auto max-w-[1440px] px-6 py-24 md:px-14">
        <Eyebrow n="03" label="With vs without" />
        <h2 className="mt-4 font-serif text-[clamp(2.5rem,4.5vw,3.75rem)] leading-none">
          What reaches you, measured.
        </h2>
        <div className="mt-12 grid gap-4 md:grid-cols-2">
          {COMPARISON.map((c) => (
            <div
              key={c.title}
              className={`border p-7 ${c.highlight ? "border-ink bg-white" : "border-line bg-white/40"}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[13px]">{c.title}</h3>
                <span className={`font-mono text-[10px] uppercase tracking-[0.12em] ${c.highlight ? "text-accent" : "text-muted"}`}>
                  {c.tag}
                </span>
              </div>
              <ul className="mt-7 space-y-4">
                {c.rows.map((r) => (
                  <li key={r.band} className="grid grid-cols-[90px_1fr_56px] items-center gap-4 text-xs">
                    <span>{r.band}</span>
                    <span className="h-1.5" role="img" aria-label={`${r.pass}% passes through`}>
                      <span
                        className={`block h-full ${c.highlight ? "bg-accent" : "bg-[#b9b7ae]"}`}
                        style={{ width: `max(3px, ${r.pass}%)` }}
                      />
                    </span>
                    <span className="text-right font-mono">{r.pass}%</span>
                  </li>
                ))}
              </ul>
              <p className="mt-8 text-xs text-muted">Share of RF signal passing through the fabric</p>
            </div>
          ))}
        </div>
      </section>

      {/* 04 · Lab results */}
      <section id="lab-results" className="grid scroll-mt-20 border-y border-line lg:grid-cols-2">
        <ImagePlaceholder label="Lab test setup photo" className="min-h-[360px] lg:min-h-[560px]" />
        <div className="flex flex-col justify-center px-6 py-16 md:px-14 lg:px-12">
          <Eyebrow n="04" label="Lab results" />
          <h2 className="mt-4 font-serif text-[clamp(2.25rem,3.5vw,3rem)] leading-tight">Independently tested</h2>
          <p className="mt-4 max-w-lg text-xs leading-relaxed text-muted">
            Shielding effectiveness per ASTM D4935, measured on new fabric and again after 100 wash cycles.
            Figures are placeholders until your lab report is in.
          </p>
          <table className="mt-8 w-full text-left text-xs">
            <thead className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
              <tr className="border-b border-line">
                <th className="pb-3 font-normal">Band</th>
                <th className="pb-3 font-normal">Attenuation</th>
                <th className="pb-3 font-normal">Blocked</th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map((r) => (
                <tr key={r.band} className="border-b border-line">
                  <td className="py-4">{r.band}</td>
                  <td className="py-4 font-mono">{r.attenuation}</td>
                  <td className="py-4 font-mono">{r.blocked}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="mt-6 flex flex-wrap gap-2">
            {CERTIFICATIONS.map((c) => (
              <li key={c} className="border border-ink/60 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.08em]">
                {c}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 05 · Further reading */}
      <section className="mx-auto max-w-[1440px] px-6 pt-24 md:px-14">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <Eyebrow n="05" label="The research" />
            <h2 className="mt-4 font-serif text-[clamp(2.5rem,4.5vw,3.75rem)] leading-none">Further reading</h2>
          </div>
          <p className="max-w-[300px] text-xs leading-relaxed text-ink/80">
            Research on mobile phone RF exposure is ongoing. These are the sources we point customers to.
          </p>
        </div>
        <div className="mt-10 grid gap-8 md:grid-cols-3 md:gap-4">
          {SOURCES.map((s) => (
            <article key={s.title} className="border-t border-ink/70 pt-4">
              <p className="eyebrow !text-muted">{s.source}</p>
              <h3 className="mt-4 font-serif text-2xl leading-tight">{s.title}</h3>
              <a
                href={s.href}
                target="_blank"
                rel="noopener noreferrer"
                className="link-underline mt-4 inline-block text-xs"
              >
                Read source
              </a>
            </article>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section
        id="questions"
        className="mx-auto grid max-w-[1440px] scroll-mt-20 gap-10 px-6 py-24 md:px-14 lg:grid-cols-[1fr_2fr]"
      >
        <h2 className="font-serif text-5xl">Questions</h2>
        <div className="border-t border-ink/70">
          {FAQ.map((f, i) => (
            <details key={f.q} open={i === 0} className="group border-b border-line">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[13px] [&::-webkit-details-marker]:hidden">
                {f.q}
                <span aria-hidden="true" className="text-base leading-none text-muted">
                  <span className="group-open:hidden">+</span>
                  <span className="hidden group-open:inline">−</span>
                </span>
              </summary>
              <p className="max-w-xl pb-6 text-[13px] leading-relaxed text-ink/70">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="grid lg:grid-cols-2">
        <div className="flex flex-col justify-center bg-surface px-6 py-20 md:px-14">
          <h2 className="font-serif text-[clamp(2.75rem,5vw,4rem)] leading-none">Wear the shield.</h2>
          <p className="mt-5 text-[13px] text-ink/80">Three inseams, four colors, 60-night wear trial.</p>
          <Link
            href="/shop"
            className="mt-8 self-start bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85"
          >
            Shop boxer briefs
          </Link>
        </div>
        <div className="relative min-h-[360px] lg:min-h-[520px]">
          <Image
            src="/products/black.jpg"
            alt="Black Shield Boxer Brief"
            fill
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover"
          />
        </div>
      </section>
    </>
  );
}
