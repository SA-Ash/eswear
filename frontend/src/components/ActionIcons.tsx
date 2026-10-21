"use client";

import { useState } from "react";

// Counter used as a React key: bumping it remounts the element so its CSS
// animation plays again. 0 means "never played" (no animation on first render).
export function useReplay() {
  const [n, setN] = useState(0);
  return [n, () => setN((x) => x + 1)] as const;
}

const HEART_PATH =
  "M12 20.5s-7.5-4.6-9.3-9.2C1.5 8.1 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.6 0 5.7 3.6 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z";

export function AnimatedHeart({ filled, play, size = 14 }: { filled: boolean; play: number; size?: number }) {
  return (
    <svg
      key={play}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
      className={play ? "animate-heart-pop" : ""}
    >
      <path d={HEART_PATH} />
    </svg>
  );
}

// Ring that ripples outward around its (relative) parent.
export function Ripple({ play, round }: { play: number; round?: boolean }) {
  if (!play) return null;
  return (
    <span
      key={play}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 animate-ring border-2 border-accent ${round ? "rounded-full" : ""}`}
    />
  );
}

// Bag icon that dashes off to the right with speed lines, then slides back in.
// Put it inside an `overflow-hidden` element so the exit is clipped.
export function DashingCart({ play, size = 15 }: { play: number; size?: number }) {
  return (
    <span className="relative inline-flex" aria-hidden="true">
      {play > 0 && (
        <span key={`lines-${play}`} className="absolute right-full top-1/2 mr-0.5 flex -translate-y-1/2 flex-col gap-[3px]">
          {[10, 14, 8].map((w, i) => (
            <span
              key={i}
              className="block h-px origin-right animate-speed-lines bg-current"
              style={{ width: w, animationDelay: `${i * 40}ms` }}
            />
          ))}
        </span>
      )}
      <svg
        key={play}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        className={play ? "animate-cart-dash" : ""}
      >
        <path d="M5 8h14l-1 12.5H6L5 8Z" />
        <path d="M9 10V6.5a3 3 0 0 1 6 0V10" />
      </svg>
    </span>
  );
}
