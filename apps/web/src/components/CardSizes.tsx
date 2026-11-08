"use client";

import { useSizes, useStock } from "@/lib/live";
import type { ColorId } from "@/lib/catalog";

// The sizes a listing card's colour comes in; sold-out sizes are struck through.
// With `colors` (a 3-pack), a size is out when any of those colours is.
export default function CardSizes({ slug, color, colors }: { slug: string; color: ColorId; colors?: ColorId[] }) {
  const sizes = useSizes(slug);
  const stockOf = useStock(slug);
  return (
    <p className="mt-2 flex flex-wrap gap-1" aria-label="Sizes">
      {sizes.map((s) => {
        const out = (colors ?? [color]).some((c) => stockOf(c, s).status === "out");
        return (
          <span
            key={s}
            title={out ? `${s}: sold out` : s}
            className={`border px-1.5 py-0.5 font-mono text-[10px] ${
              out ? "border-line text-muted/60 line-through" : "border-line text-ink/80"
            }`}
          >
            {s}
          </span>
        );
      })}
    </p>
  );
}
