"use client";

import { contentApi, useApi } from "@/lib/content";

// Lab table, report download and FAQs from the API (T18). The page renders the
// static copy first and keeps it if the API can't be reached.

export type StaticResult = { band: string; attenuation: string; blocked: string };
export type StaticFaq = { q: string; a: string };

export function LabResultsTable({ fallback }: { fallback: StaticResult[] }) {
  const live = useApi(contentApi.labResults);
  const rows: StaticResult[] = live?.length
    ? live
        .filter((r) => r.condition === "new")
        .map((r) => ({
          band: `${r.frequencyLabel} · ${r.band}`,
          attenuation: `${r.attenuationDb < 0 ? "−" : ""}${Math.abs(r.attenuationDb)} dB`,
          blocked: `${r.blockedPct.toFixed(2)}%`,
        }))
    : fallback;

  return (
    <table className="mt-8 w-full text-left text-xs">
      <thead className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
        <tr className="border-b border-line">
          <th className="pb-3 font-normal">Band</th>
          <th className="pb-3 font-normal">Attenuation</th>
          <th className="pb-3 font-normal">Blocked</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.band} className="border-b border-line">
            <td className="py-4">{r.band}</td>
            <td className="py-4 font-mono">{r.attenuation}</td>
            <td className="py-4 font-mono">{r.blocked}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The CSIR-NPL shielding test report (static PDF in public/reports). */
export const LAB_REPORT_URL = "/reports/npl-shielding-test-report.pdf";

export function LabReportButton() {
  return (
    <div className="mt-6">
      <a
        href={LAB_REPORT_URL}
        target="_blank"
        rel="noopener"
        download="ØSwear-CSIR-NPL-Test-Report.pdf"
        className="inline-block border border-ink px-6 py-3.5 text-xs hover:bg-ink hover:text-white"
      >
        Download lab report (CSIR-NPL, PDF)
      </a>
    </div>
  );
}

export function ScienceFaqs({ fallback }: { fallback: StaticFaq[] }) {
  const live = useApi(() => contentApi.faqs("science"));
  const faqs = live?.length ? live.map((f) => ({ q: f.question, a: f.answer })) : fallback;

  return (
    <div className="border-t border-ink/70">
      {faqs.map((f, i) => (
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
  );
}
