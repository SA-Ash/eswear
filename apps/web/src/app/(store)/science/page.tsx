import type { Metadata } from "next";
import Link from "next/link";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import { COLORS, photoFor } from "@/lib/catalog";
import ShieldLayers from "./ShieldLayers";
import { LAB_REPORT_URL, LabReportButton, LabResultsTable, ScienceFaqs } from "./ScienceLive";

export const metadata: Metadata = { title: "The Science | Eswear" };

const STATS = [
  { value: "99%", label: "Average RF signal blocked in lab testing" },
  { value: "4 bands", label: "900 MHz to 3.3 GHz · 2G, 4G, Wi-Fi and 5G" },
  { value: "30 dB", label: "Shielding effectiveness at 3.3 GHz (5G)" },
  { value: "CSIR-NPL", label: "National Physical Laboratory, New Delhi" },
];

const PROBLEM = [
  { value: "4–5 h", label: "Average daily screen time; the rest of the day the phone sits in a pocket" },
  { value: "0 mm", label: "Distance between a pocketed phone and the body" },
  { value: "24/7", label: "Background signalling to towers, even on standby" },
  { value: "1 bar", label: "Weak signal makes the phone transmit at higher power" },
];

// Share of RF signal passing through the fabric. Shielded: CSIR-NPL report 25050124/D#6.03a/T-013
// (passing = 10^(−dB/10)). The cotton reference is illustrative, not measured.
const COMPARISON = [
  {
    title: "Regular cotton brief",
    tag: "Reference",
    highlight: false,
    rows: [
      { band: "900 MHz · 2G/4G", pass: 98 },
      { band: "2.4 GHz · Wi-Fi", pass: 97 },
      { band: "3.3 GHz · 5G", pass: 96 },
    ],
  },
  {
    title: "Eswear Shielded Brief",
    tag: "Shielded zone",
    highlight: true,
    rows: [
      { band: "900 MHz · 2G/4G", pass: 1.12 },
      { band: "2.4 GHz · Wi-Fi", pass: 0.65 },
      { band: "3.3 GHz · 5G", pass: 0.1 },
    ],
  },
];

const RESULTS = [
  { band: "900 MHz · 2G/4G", attenuation: "−19.5 dB", blocked: "98.88%" },
  { band: "1200 MHz · L-band", attenuation: "−18.7 dB", blocked: "98.65%" },
  { band: "2400 MHz · Wi-Fi", attenuation: "−21.9 dB", blocked: "99.35%" },
  { band: "3300 MHz · 5G", attenuation: "−30 dB", blocked: "99.90%" },
];

const CERTIFICATIONS = ["CSIR-NPL tested", "TEM cell method", "Report 25050124/D#6.03a/T-013"];

// Peer-reviewed papers first. Summaries are kept to what each paper concludes.
const SOURCES = [
  {
    source: "Environ Int · 2014 · Adams et al.",
    title: "Effect of mobile telephones on sperm quality: a systematic review and meta-analysis",
    finding:
      "Pooled 10 studies (1,492 samples). Mobile phone exposure was associated with lower sperm motility and viability; effects on concentration were less clear.",
    href: "https://pubmed.ncbi.nlm.nih.gov/24927498/",
    cta: "Read on PubMed",
  },
  {
    source: "Environ Int · 2024 · Kenny et al.",
    title:
      "The effects of radiofrequency exposure on male fertility: a systematic review with dose-response meta-analysis",
    finding:
      "A WHO-commissioned review of 9 human studies. It rates the evidence as very uncertain and calls for more rigorous studies with better exposure measurement.",
    href: "https://pubmed.ncbi.nlm.nih.gov/38880061/",
    cta: "Read on PubMed",
  },
  {
    source: "WHO · IARC · 2011",
    title: "Classification of RF electromagnetic fields",
    finding:
      "IARC classified radiofrequency electromagnetic fields as possibly carcinogenic to humans (Group 2B).",
    href: "https://www.iarc.who.int/wp-content/uploads/2018/07/pr208_E.pdf",
    cta: "Read source",
  },
  {
    source: "FCC",
    title: "Specific Absorption Rate (SAR) for cell phones",
    finding:
      "How phone RF exposure limits are measured, and why tests use a separation distance from the body.",
    href: "https://www.fcc.gov/general/specific-absorption-rate-sar-cellular-telephones",
    cta: "Read source",
  },
];

const FAQ = [
  {
    q: "Does it affect my phone signal?",
    a: "No. The shielded panel sits between your phone and your body, not around the phone. Signal to the tower is unaffected.",
  },
  {
    q: "Does the shielding wash out?",
    a: "No. The steel fibers are knitted into the mesh, not printed or coated on. Lab tests show shielding retained after 100+ washes. Wash cold and use the mesh wash bag to protect the panel.",
  },
  {
    q: "Is the steel layer safe against the skin?",
    a: "The steel layer never touches you — it sits between the modal outer and a modal lining. The fabric is OEKO-TEX® Standard 100 certified.",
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
          on. <em>So is our shielded brief.</em>
        </h1>
        <p className="mx-auto mt-8 max-w-[480px] text-[15px] leading-relaxed text-ink/80">
          Every Eswear brief carries a three-layer panel with a stainless steel core, built to reflect the
          radio-frequency energy your phone sends out while it sits in your pocket.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          <Link href="/shop" className="bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85">
            Shop boxer briefs
          </Link>
          <a
            href={LAB_REPORT_URL}
            target="_blank"
            rel="noopener"
            download="ØSwear-CSIR-NPL-Test-Report.pdf"
            className="border border-ink px-8 py-4 text-[13px] hover:bg-ink hover:text-white"
          >
            Download lab report
          </a>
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
              The shielded panel works on the Faraday principle: a conductive surface reflects electromagnetic
              waves instead of letting them pass. We place it only across the pouch and front pocket zone, so
              the rest of the brief stays plain, breathable modal.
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
                <span
                  className={`font-mono text-[10px] uppercase tracking-[0.12em] ${c.highlight ? "text-accent" : "text-muted"}`}
                >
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
        <ImagePlaceholder
          label="An RF meter reading the signal from a phone in a jeans pocket"
          src="/photos/rf-meter-reading.jpg"
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="min-h-[360px] lg:min-h-[560px]"
        />
        <div className="flex flex-col justify-center px-6 py-16 md:px-14 lg:px-12">
          <Eyebrow n="04" label="Lab results" />
          <h2 className="mt-4 font-serif text-[clamp(2.25rem,3.5vw,3rem)] leading-tight">
            Independently tested
          </h2>
          <p className="mt-4 max-w-lg text-xs leading-relaxed text-muted">
            Shielding effectiveness of the fabric, measured by CSIR-National Physical Laboratory, New Delhi,
            in a TEM cell (report 25050124/D#6.03a/T-013, June 2025). Uncertainty ±1.0 dB (±1.5 dB at 3.3
            GHz).
          </p>
          <LabResultsTable fallback={RESULTS} />
          <ul className="mt-6 flex flex-wrap gap-2">
            {CERTIFICATIONS.map((c) => (
              <li
                key={c}
                className="border border-ink/60 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.08em]"
              >
                {c}
              </li>
            ))}
          </ul>
          <LabReportButton />
        </div>
      </section>

      {/* 05 · Further reading */}
      <section className="mx-auto max-w-[1440px] px-6 pt-24 md:px-14">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <Eyebrow n="05" label="The research" />
            <h2 className="mt-4 font-serif text-[clamp(2.5rem,4.5vw,3.75rem)] leading-none">
              Further reading
            </h2>
          </div>
          <p className="max-w-[300px] text-xs leading-relaxed text-ink/80">
            Research on mobile phone RF exposure is ongoing. These are the sources we point customers to.
          </p>
        </div>
        <div className="mt-10 grid gap-8 md:grid-cols-2 md:gap-x-4 md:gap-y-10 lg:grid-cols-4">
          {SOURCES.map((s) => (
            <article key={s.title} className="border-t border-ink/70 pt-4">
              <p className="eyebrow !text-muted">{s.source}</p>
              <h3 className="mt-4 font-serif text-xl leading-snug">{s.title}</h3>
              <p className="mt-3 text-xs leading-relaxed text-ink/75">{s.finding}</p>
              <a
                href={s.href}
                target="_blank"
                rel="noopener noreferrer"
                className="link-underline mt-4 inline-block text-xs"
              >
                {s.cta}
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
        <ScienceFaqs fallback={FAQ} />
      </section>

      {/* CTA */}
      <section className="grid lg:grid-cols-2">
        <div className="flex flex-col justify-center bg-surface px-6 py-20 md:px-14">
          <h2 className="font-serif text-[clamp(2.75rem,5vw,4rem)] leading-none">Get shielded.</h2>
          <p className="mt-5 text-[13px] text-ink/80">Three colours, sizes S to XXL, free delivery.</p>
          <Link
            href="/shop"
            className="mt-8 self-start bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85"
          >
            Shop boxer briefs
          </Link>
        </div>
        {/* The three colours, each in its own 3:4 photo (nothing cropped). */}
        <div className="grid grid-cols-3 self-center">
          {COLORS.map((c) => (
            <Link key={c.id} href={`/shop/shield-boxer-brief?color=${c.id}`} className="group block">
              <ImagePlaceholder
                label={`${c.name} Shielded Boxer Brief`}
                src={photoFor(c.id)}
                sizes="(min-width: 1024px) 17vw, 33vw"
                className="aspect-[3/4] transition-opacity group-hover:opacity-90"
              />
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
