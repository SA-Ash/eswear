"use client";

import Image from "next/image";
import { useState } from "react";

const LAYERS = [
  {
    name: "Outer · Modal jersey",
    body: "The surface you see and feel. 90% modal, 10% elastane for softness and recovery.",
  },
  {
    name: "Core · Stainless steel mesh",
    body: "Fine stainless steel fibers knitted into a flexible, conductive mesh. Reflects RF energy outward and keeps its shielding wash after wash.",
  },
  {
    name: "Inner · Modal lining",
    body: "Keeps the steel layer off your skin. Soft, breathable modal against the body.",
  },
];

// Photo with the shielded zone marked, plus the layer list. Hovering or focusing a
// layer highlights it; the core layer is highlighted by default.
export default function ShieldLayers() {
  const [active, setActive] = useState(1);

  return (
    <div className="mt-12 grid items-center gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-14">
      <div className="relative aspect-square w-full overflow-hidden bg-[#e9e7e1]">
        <Image
          src="/products/black.jpg"
          alt="Shielded Boxer Brief with the shielded zone marked"
          fill
          sizes="(min-width: 1024px) 45vw, 100vw"
          className="object-cover"
        />
        {/* Shielded zone: the front pouch panel, between the two seams (photo cropped to a square). */}
        <div
          className={`absolute left-[24%] top-[33%] h-[35%] w-[25%] border border-dashed transition-colors ${
            active === 1 ? "border-[#e0a37f]" : "border-white/70"
          }`}
        >
          <span className="absolute -top-6 left-0 bg-white px-1.5 py-0.5 font-mono text-[9px] tracking-[0.12em] text-ink">
            SHIELDED ZONE
          </span>
        </div>
      </div>

      <ol className="border-t border-white/15">
        {LAYERS.map((l, i) => (
          <li
            key={l.name}
            tabIndex={0}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            className={`grid cursor-default grid-cols-[48px_1fr] border-b py-5 outline-none transition-colors ${
              active === i ? "border-accent" : "border-white/15"
            }`}
          >
            <span className="pt-1 font-mono text-[10px] text-white/50">{String(i + 1).padStart(2, "0")}</span>
            <div>
              <h3 className={`font-serif text-2xl transition-colors ${active === i ? "text-[#e0a37f]" : ""}`}>
                {l.name}
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-white/70">{l.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
