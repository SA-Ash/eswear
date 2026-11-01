"use client";

import { useLayoutEffect, useRef } from "react";
import { SIZES, type Size } from "@/lib/catalog";

// Waist, from the size chart on the pack (inches); centimetres converted.
const ALL_ROWS: { size: Size; waistIn: string; waistCm: string }[] = [
  { size: "S", waistIn: "28–30", waistCm: "71–76" },
  { size: "M", waistIn: "30–32", waistCm: "76–81" },
  { size: "L", waistIn: "32–34", waistCm: "81–86" },
  { size: "XL", waistIn: "34–36", waistCm: "86–91" },
  { size: "XXL", waistIn: "36–38", waistCm: "91–97" },
];
// Only the sizes on sale (lib/catalog SIZES).
const CHART = ALL_ROWS.filter((r) => SIZES.includes(r.size));

// "Size guide" link that opens the size chart in a modal over a blurred page.
// Picking a row selects that size and closes the modal.
export default function SizeGuide({
  selected,
  isAvailable,
  onSelect,
}: {
  selected: Size;
  isAvailable: (size: Size) => boolean;
  onSelect: (size: Size) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const close = () => dialogRef.current?.close();

  // Close if the page gets hidden by a navigation (Activity keeps the DOM around).
  useLayoutEffect(() => () => dialogRef.current?.close(), []);

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} className="link-underline">
        Size guide
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="size-guide-title"
        onClick={(e) => e.target === e.currentTarget && close()}
        className="m-auto w-[min(560px,calc(100vw-32px))] bg-bg p-0 text-ink shadow-2xl backdrop:bg-ink/30 backdrop:backdrop-blur-md"
      >
        <div className="p-7 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="eyebrow">Fit &amp; sizing</p>
              <h2 id="size-guide-title" className="mt-3 font-serif text-4xl">
                Size guide
              </h2>
            </div>
            <button type="button" aria-label="Close" onClick={close} className="p-1 text-muted hover:text-ink">
              <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <p className="mt-4 text-[13px] leading-relaxed text-ink/80">
            True to size with a close, non-compressive fit. Between sizes? Size up.
          </p>

          <table className="mt-6 w-full text-left text-xs">
            <thead className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
              <tr className="border-b border-ink/70">
                <th className="pb-3 font-normal">Size</th>
                <th className="pb-3 font-normal">Waist (in)</th>
                <th className="pb-3 font-normal">Waist (cm)</th>
                <th className="pb-3 font-normal">
                  <span className="sr-only">Select</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {CHART.map((row) => {
                const available = isAvailable(row.size);
                const active = row.size === selected;
                return (
                  <tr key={row.size} className={`border-b border-line ${active ? "bg-white/70" : ""}`}>
                    <td className="py-3.5 pl-2 font-medium">{row.size}</td>
                    <td className="py-3.5">{row.waistIn}&quot;</td>
                    <td className="py-3.5">{row.waistCm}</td>
                    <td className="py-3.5 pr-2 text-right">
                      {active ? (
                        <span className="text-muted">Selected</span>
                      ) : available ? (
                        <button
                          type="button"
                          onClick={() => {
                            onSelect(row.size);
                            close();
                          }}
                          className="link-underline"
                        >
                          Select {row.size}
                        </button>
                      ) : (
                        <span className="text-muted">Sold out</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="mt-6 bg-surface/70 p-4 text-xs leading-relaxed text-ink/80">
            <p className="text-ink">How to measure</p>
            <p className="mt-1">
              Measure around your natural waistline, just above the hip bones, with the tape snug but
              not tight.
            </p>
          </div>
        </div>
      </dialog>
    </>
  );
}
