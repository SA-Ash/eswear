"use client";

import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import type { GalleryImage } from "@/lib/catalog";

// Close to the 3:4 product photos, so they are barely cropped.
const SLOTS = ["col-span-2 aspect-[4/5]", "aspect-[4/5]", "aspect-[4/5]"];

export default function ProductGallery({ images }: { images: GalleryImage[] }) {
  const [open, setOpen] = useState<number | null>(null);

  // Close the viewer if this page gets hidden by a navigation (Activity keeps state).
  useLayoutEffect(() => () => setOpen(null), []);

  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 self-start">
        {images.map((img, i) => (
          <div key={img.label} className={`relative ${SLOTS[i] ?? "aspect-[4/5]"}`}>
            <button
              type="button"
              onClick={() => setOpen(i)}
              aria-label={`View ${img.label} full screen`}
              className="group block h-full w-full cursor-zoom-in"
            >
              <ImagePlaceholder
                label={img.label}
                src={img.src}
                sizes={i === 0 ? "(min-width: 1024px) 55vw, 100vw" : "(min-width: 1024px) 27vw, 50vw"}
                className="h-full w-full transition-opacity group-hover:opacity-90"
              />
            </button>
          </div>
        ))}
      </div>
      {open !== null && (
        <ImageViewer images={images} start={open} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

const ZOOM_STEPS = [1, 1.5, 2, 2.5, 3, 4];
const CLICK_ZOOM = 2.5;

function ImageViewer({
  images,
  start,
  onClose,
}: {
  images: GalleryImage[];
  start: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(1);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });

  const image = images[index];
  const zoomed = zoom > 1;

  const go = useCallback(
    (i: number) => {
      if (i < 0 || i >= images.length) return;
      setIndex(i);
      setZoom(1);
      setOrigin({ x: 50, y: 50 });
    },
    [images.length],
  );

  const step = useCallback((dir: 1 | -1) => {
    setZoom((z) => {
      const i = ZOOM_STEPS.indexOf(z);
      return ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, i + dir))];
    });
  }, []);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
      else if (e.key === "+" || e.key === "=") step(1);
      else if (e.key === "-") step(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [index, go, step, onClose]);

  function pointAt(e: React.PointerEvent | React.MouseEvent) {
    const r = e.currentTarget.getBoundingClientRect();
    setOrigin({
      x: ((e.clientX - r.left) / r.width) * 100,
      y: ((e.clientY - r.top) / r.height) * 100,
    });
  }

  const iconBtn =
    "flex h-8 w-8 items-center justify-center border border-white/25 text-white/90 hover:border-white disabled:opacity-30 disabled:hover:border-white/25";
  const arrow =
    "absolute top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 text-white hover:border-white";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Product image viewer"
      className="fixed inset-0 z-50 flex flex-col bg-[#1c1c1a]/75 text-white backdrop-blur-xl"
    >
      <div className="flex items-center justify-between px-6 py-5 md:px-8">
        <p className="font-mono text-[11px] tracking-wide text-white/80">
          {index + 1} / {images.length} · {image.label}
        </p>
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <button type="button" aria-label="Zoom out" disabled={!zoomed} onClick={() => step(-1)} className={iconBtn}>
            −
          </button>
          <span className="w-12 text-center text-white/80" aria-live="polite">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={zoom === ZOOM_STEPS.at(-1)}
            onClick={() => step(1)}
            className={iconBtn}
          >
            +
          </button>
          <button type="button" aria-label="Close" autoFocus onClick={onClose} className={`${iconBtn} ml-3`}>
            ✕
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 px-6 md:px-20">
        {index > 0 && (
          <button type="button" aria-label="Previous image" onClick={() => go(index - 1)} className={`${arrow} left-4 md:left-6`}>
            <Chevron dir="left" />
          </button>
        )}
        {index < images.length - 1 && (
          <button type="button" aria-label="Next image" onClick={() => go(index + 1)} className={`${arrow} right-4 md:right-6`}>
            <Chevron dir="right" />
          </button>
        )}

        <div
          onClick={(e) => {
            if (zoomed) {
              setZoom(1);
            } else {
              pointAt(e);
              setZoom(CLICK_ZOOM);
            }
          }}
          onPointerMove={(e) => zoomed && pointAt(e)}
          className={`relative h-full overflow-hidden ${zoomed ? "cursor-zoom-out" : "cursor-zoom-in"}`}
        >
          <div
            className="flex h-full items-center justify-center transition-transform duration-200 ease-out"
            style={{ transform: `scale(${zoom})`, transformOrigin: `${origin.x}% ${origin.y}%` }}
          >
            {image.src ? (
              <div className="relative h-full max-h-[min(70vh,720px)] w-full">
                <Image
                  key={image.src}
                  src={image.src}
                  alt={image.label}
                  fill
                  sizes="(min-width: 768px) 70vw, 100vw"
                  className="object-contain"
                  draggable={false}
                />
              </div>
            ) : (
              <ImagePlaceholder label={image.label} className="aspect-[3/4] h-full max-h-[min(70vh,720px)]" />
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 px-6 py-5">
        <div className="flex gap-2">
          {images.map((img, i) => (
            <button
              key={img.label}
              type="button"
              aria-label={`Show ${img.label}`}
              aria-current={i === index ? "true" : undefined}
              onClick={() => go(i)}
              className={`relative h-12 w-10 overflow-hidden border ${
                i === index ? "border-white" : "border-white/20 opacity-60 hover:opacity-100"
              }`}
            >
              {img.src ? (
                <Image src={img.src} alt="" fill sizes="40px" className="object-cover" />
              ) : (
                <span className="block h-full w-full bg-white/15" />
              )}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-white/50">
          {zoomed
            ? "Move cursor to pan · Click to zoom out"
            : "Click image to zoom · ← → to browse · Esc to close"}
        </p>
      </div>
    </div>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d={dir === "right" ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"} />
    </svg>
  );
}
