"use client";

import { FREE_DELIVERY } from "@/lib/features";
import { dismissAnnouncement, useAnnouncementDismissed } from "@/lib/store";

// Top promo strip. Closing it hides it on every page and remembers the choice.
export default function AnnouncementBar() {
  const dismissed = useAnnouncementDismissed();
  if (dismissed) return null;

  return (
    <div className="relative bg-ink px-10 py-2 text-center text-[11px] tracking-wide text-white">
      {FREE_DELIVERY ? "Free delivery on every order" : "Free shipping on 3-packs"} · Lab-tested by CSIR-NPL
      <button
        type="button"
        onClick={dismissAnnouncement}
        aria-label="Dismiss announcement"
        className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center text-white/60 transition-colors hover:text-white md:right-4"
      >
        <svg width="10" height="10" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
}
