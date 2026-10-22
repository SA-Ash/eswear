"use client";

import { useState } from "react";
import type { Tip } from "@eswear/shared";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import { TIP_CATEGORY_LABEL, useTips } from "@/lib/content";
import { PageHeading, chipClass, panelClass } from "../ui";

type Filter = "all" | Tip["category"] | "saved";

export default function ExposureTips() {
  const { tips, toggleSaved } = useTips();
  const [filter, setFilter] = useState<Filter>("all");
  const [reading, setReading] = useState(false);

  const featured = tips?.find((t) => t.featured);
  const rest = (tips ?? []).filter((t) => t !== featured);
  const savedCount = (tips ?? []).filter((t) => t.saved).length;

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    ...(Object.entries(TIP_CATEGORY_LABEL) as [Tip["category"], string][]).map(([id, label]) => ({ id, label })),
    { id: "saved", label: `Saved (${savedCount})` },
  ];

  const shown = rest
    .map((t, i) => ({ ...t, number: String(i + 1).padStart(2, "0") }))
    .filter((t) => (filter === "all" ? true : filter === "saved" ? t.saved : t.category === filter));

  return (
    <div>
      <PageHeading title="Exposure tips" subtitle="Small daily habits that work alongside your briefs." />

      {featured && (
        <article id={featured.slug} className="mt-8 grid scroll-mt-24 lg:grid-cols-[1.2fr_1fr]">
          <ImagePlaceholder label="Feature: phone on a desk, not in pocket" className="min-h-[260px]" />
          <div className="flex flex-col justify-center bg-surface p-8 lg:px-10">
            <p className="eyebrow">Featured · {featured.readMinutes} min read</p>
            <h2 className="mt-4 font-serif text-[clamp(1.75rem,2.6vw,2.25rem)] leading-tight">{featured.title}</h2>
            <p className="mt-4 text-xs leading-relaxed text-ink/80">{featured.summary}</p>
            {reading && (
              <div className="mt-4 space-y-3 text-xs leading-relaxed text-ink/80">
                {featured.body.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            )}
            <div className="mt-5 flex items-center gap-5">
              <button
                type="button"
                aria-expanded={reading}
                onClick={() => setReading((r) => !r)}
                className="link-underline text-xs"
              >
                {reading ? "Show less" : "Read article"}
              </button>
              <SaveButton tip={featured} onToggle={toggleSaved} />
            </div>
          </div>
        </article>
      )}

      <div className="mt-8 flex flex-wrap gap-1.5">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={chipClass(filter === f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {tips === undefined ? (
        <p className="py-20 text-center text-sm text-muted">Loading tips…</p>
      ) : tips === null ? (
        <p role="alert" className="py-20 text-center text-sm text-muted">
          Couldn&apos;t load tips right now. Please try again.
        </p>
      ) : shown.length === 0 ? (
        <p className="py-20 text-center text-sm text-muted">
          {filter === "saved" ? "No saved tips yet. Tap Save on any tip to keep it here." : "No tips here yet."}
        </p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((t) => (
            <section key={t.id} id={t.slug} className={`${panelClass} scroll-mt-24 p-6`}>
              <div className="flex items-center justify-between">
                <p className="eyebrow">
                  {t.number} · {TIP_CATEGORY_LABEL[t.category]}
                </p>
                <SaveButton tip={t} onToggle={toggleSaved} />
              </div>
              <h3 className="mt-4 font-serif text-2xl leading-tight">{t.title}</h3>
              <p className="mt-3 text-xs leading-relaxed text-ink/70">{t.summary}</p>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function SaveButton({ tip, onToggle }: { tip: Tip; onToggle: (t: Tip) => void }) {
  return (
    <button
      type="button"
      aria-pressed={tip.saved}
      aria-label={`${tip.saved ? "Unsave" : "Save"} ${tip.title}`}
      onClick={() => onToggle(tip)}
      className={`text-[11px] ${tip.saved ? "text-ink" : "text-muted hover:text-ink"}`}
    >
      {tip.saved ? "Saved" : "Save"}
    </button>
  );
}
