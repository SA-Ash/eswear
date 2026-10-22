"use client";

import { useRef } from "react";

// Six one-digit boxes; pasting a code fills them all.
export default function CodeInput({ value, onChange, invalid }: { value: string[]; onChange: (v: string[]) => void; invalid: boolean }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  function set(i: number, digit: string) {
    const next = [...value];
    next[i] = digit;
    onChange(next);
  }

  return (
    <div className="flex gap-2" onPaste={(e) => {
      const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6).split("");
      if (!digits.length) return;
      e.preventDefault();
      onChange(Array.from({ length: 6 }, (_, i) => digits[i] ?? ""));
      refs.current[Math.min(digits.length, 5)]?.focus();
    }}>
      {value.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${i + 1}`}
          maxLength={1}
          autoFocus={i === 0}
          onChange={(e) => {
            const digit = e.target.value.replace(/\D/g, "").slice(-1);
            set(i, digit);
            if (digit) refs.current[i + 1]?.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !value[i]) refs.current[i - 1]?.focus();
            if (e.key === "ArrowLeft") refs.current[i - 1]?.focus();
            if (e.key === "ArrowRight") refs.current[i + 1]?.focus();
          }}
          className={`h-14 w-12 border bg-white/60 text-center text-xl focus:outline-none ${
            invalid ? "border-accent" : d ? "border-ink/70" : "border-line focus:border-ink"
          }`}
        />
      ))}
    </div>
  );
}
