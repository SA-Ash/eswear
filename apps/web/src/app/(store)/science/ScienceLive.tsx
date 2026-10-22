"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/api/client";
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

/** Opens the latest lab report (a short-lived signed link). */
export function LabReportButton() {
  const reports = useApi(contentApi.labReports);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const report = reports?.[0];
  if (!report) return null;

  async function open() {
    // Open the tab inside the click (pop-up blockers), then point it at the signed link.
    const tab = window.open("", "_blank");
    setBusy(true);
    setError("");
    try {
      const { url } = await contentApi.labReportUrl(report!.id);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else window.location.assign(url);
    } catch (err) {
      tab?.close();
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className="border border-ink px-6 py-3.5 text-xs hover:bg-ink hover:text-white disabled:opacity-60"
      >
        {busy ? "Opening…" : `Download lab report (${report.standard}, PDF)`}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-xs text-accent">
          {error}
        </p>
      )}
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
