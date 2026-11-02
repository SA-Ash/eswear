"use client";

import { useState } from "react";
import { rupees } from "@/lib/admin/api";

/** Daily revenue bars (SVG, no chart library). Hover or tap a bar for the day's figures. */
export function RevenueChart({
  series,
}: {
  series: { date: string; revenuePaise: number; orders: number }[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...series.map((d) => d.revenuePaise));
  const shown = hover ?? series.length - 1;
  const day = series[shown];
  const label = (iso: string) =>
    new Date(`${iso}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <div>
      {day && (
        <p className="mb-3 text-[13px]">
          <span className="font-medium">{label(day.date)}</span>
          <span className="text-muted">
            {" "}
            · {rupees(day.revenuePaise)} · {day.orders} {day.orders === 1 ? "order" : "orders"}
          </span>
        </p>
      )}
      <div
        className="flex h-40 items-end gap-[3px]"
        role="img"
        aria-label={`Revenue per day, highest ${rupees(max)}`}
        onMouseLeave={() => setHover(null)}
      >
        {series.map((d, i) => (
          <button
            key={d.date}
            type="button"
            aria-label={`${label(d.date)}: ${rupees(d.revenuePaise)}`}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onClick={() => setHover(i)}
            className="group flex h-full flex-1 items-end"
          >
            <span
              className={`block w-full rounded-t-sm transition-colors ${
                i === shown ? "bg-accent" : "bg-ink/80 group-hover:bg-ink"
              }`}
              style={{ height: `${Math.max(2, (d.revenuePaise / max) * 100)}%` }}
            />
          </button>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-muted">
        <span>{series[0] && label(series[0].date)}</span>
        <span>{series.at(-1) && label(series.at(-1)!.date)}</span>
      </div>
    </div>
  );
}
