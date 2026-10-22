"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

// Controlled modal on a native <dialog> over a blurred page. Esc, the ✕ and
// clicking the backdrop all call onClose.
export default function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Close if the page gets hidden by a navigation (Activity keeps it mounted).
  useLayoutEffect(() => () => ref.current?.close(), []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto w-[min(480px,calc(100vw-32px))] bg-bg p-0 text-ink shadow-2xl backdrop:bg-ink/30 backdrop:backdrop-blur-md"
    >
      {open && (
        <div className="p-7 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="modal-title" className="font-serif text-[2rem] leading-tight">
                {title}
              </h2>
              {subtitle && <p className="mt-1.5 text-xs text-ink/70">{subtitle}</p>}
            </div>
            <button type="button" aria-label="Close" onClick={onClose} className="p-1 text-muted hover:text-ink">
              <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="mt-6">{children}</div>
        </div>
      )}
    </dialog>
  );
}
