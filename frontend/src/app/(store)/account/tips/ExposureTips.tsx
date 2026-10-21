"use client";

import { useState } from "react";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import { FEATURED_ARTICLE, TIPS, TIP_CATEGORIES, type TipCategory } from "@/lib/account";
import { toggleSavedTip, useSavedTips } from "@/lib/store";
import { PageHeading, chipClass, panelClass } from "../ui";

type Filter = "all" | TipCategory | "saved";

export default function ExposureTips() {
  const saved = useSavedTips();
  const [filter, setFilter] = useState<Filter>("all");
  const [reading, setReading] = useState(false);

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: "All" },
    ...TIP_CATEGORIES,
    { id: "saved", label: `Saved (${saved.length})` },
  ];

  const tips = TIPS.map((t, i) => ({ ...t, number: String(i + 1).padStart(2, "0") })).filter((t) =>
    filter === "all" ? true : filter === "saved" ? saved.includes(t.id) : t.category === filter,
  );

  return (
    <div>
      <PageHeading title="Exposure tips" subtitle="Small daily habits that work alongside your briefs." />

      <article className="mt-8 grid lg:grid-cols-[1.2fr_1fr]">
        <ImagePlaceholder label="Feature: phone on a desk, not in pocket" className="min-h-[260px]" />
        <div className="flex flex-col justify-center bg-surface p-8 lg:px-10">
          <p className="eyebrow">Featured · {FEATURED_ARTICLE.readTime}</p>
          <h2 className="mt-4 font-serif text-[clamp(1.75rem,2.6vw,2.25rem)] leading-tight">
            {FEATURED_ARTICLE.title}
          </h2>
          <p className="mt-4 text-xs leading-relaxed text-ink/80">{FEATURED_ARTICLE.intro}</p>
          {reading && (
            <div className="mt-4 space-y-3 text-xs leading-relaxed text-ink/80">
              {FEATURED_ARTICLE.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          )}
          <button
            type="button"
            aria-expanded={reading}
            onClick={() => setReading((r) => !r)}
            className="link-underline mt-5 self-start text-xs"
          >
            {reading ? "Show less" : "Read article"}
          </button>
        </div>
      </article>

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

      {tips.length === 0 ? (
        <p className="py-20 text-center text-sm text-muted">
          {filter === "saved" ? "No saved tips yet. Tap Save on any tip to keep it here." : "No tips here yet."}
        </p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tips.map((t) => {
            const isSaved = saved.includes(t.id);
            return (
              <section key={t.id} className={`${panelClass} p-6`}>
                <div className="flex items-center justify-between">
                  <p className="eyebrow">
                    {t.number} · {TIP_CATEGORIES.find((c) => c.id === t.category)!.label}
                  </p>
                  <button
                    type="button"
                    aria-pressed={isSaved}
                    aria-label={`${isSaved ? "Unsave" : "Save"} ${t.title}`}
                    onClick={() => toggleSavedTip(t.id)}
                    className={`text-[11px] ${isSaved ? "text-ink" : "text-muted hover:text-ink"}`}
                  >
                    {isSaved ? "Saved" : "Save"}
                  </button>
                </div>
                <h3 className="mt-4 font-serif text-2xl leading-tight">{t.title}</h3>
                <p className="mt-3 text-xs leading-relaxed text-ink/70">{t.body}</p>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
