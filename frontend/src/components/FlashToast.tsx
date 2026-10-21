"use client";

import { useEffect } from "react";
import { setFlash, useFlash } from "@/lib/store";

const SHOW_MS = 4500;

// Bottom toast for one-off confirmations set with setFlash().
export default function FlashToast() {
  const message = useFlash();

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setFlash(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [message]);

  if (!message) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-6 z-50 mx-auto flex w-[min(520px,calc(100vw-32px))] animate-fade-in items-center gap-3 bg-ink px-5 py-4 text-xs text-white shadow-2xl"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      </svg>
      <p className="flex-1">{message}</p>
      <button type="button" aria-label="Dismiss" onClick={() => setFlash(null)} className="text-white/60 hover:text-white">
        ✕
      </button>
    </div>
  );
}
