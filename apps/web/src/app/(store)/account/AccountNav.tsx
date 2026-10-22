"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef } from "react";
import { REFILL_ENABLED } from "@/lib/features";
import { signOut, useProfile } from "@/lib/store";

const MENU: { label: string; href?: string }[] = [
  { label: "Overview", href: "/account" },
  { label: "Profile", href: "/account/profile" },
  // Refill Plan: switched off for now (lib/features.ts).
  ...(REFILL_ENABLED ? [{ label: "Refill Plan", href: "/account/refill" }] : []),
  { label: "Order history", href: "/account/orders" },
  { label: "Wishlist", href: "/account/wishlist" },
  { label: "Exposure tips", href: "/account/tips" },
  { label: "Addresses", href: "/account/addresses" },
  { label: "Payment", href: "/account/payment" },
];

export default function AccountNav() {
  const pathname = usePathname();
  const router = useRouter();
  const profile = useProfile();
  const dialogRef = useRef<HTMLDialogElement>(null);

  function handleSignOut() {
    // Close before navigating: the layout stays mounted (hidden) after we leave.
    dialogRef.current?.close();
    void signOut();
    router.push("/");
  }

  return (
    <aside className="text-[13px]">
      <p className="font-serif text-3xl">Hi, {profile.firstName}</p>
      <nav className="mt-8 flex flex-wrap gap-x-5 gap-y-1 md:flex-col md:gap-0">
        {MENU.map((m) =>
          !m.href ? (
            <span key={m.label} title="Coming soon" className="cursor-default py-2 text-muted md:pl-4">
              {m.label}
            </span>
          ) : m.href === pathname || (m.href !== "/account" && pathname.startsWith(`${m.href}/`)) ? (
            <span key={m.label} aria-current="page" className="border-ink py-2 text-ink md:border-l md:pl-4">
              {m.label}
            </span>
          ) : (
            <Link key={m.label} href={m.href} className="py-2 text-ink/70 hover:text-ink md:pl-4">
              {m.label}
            </Link>
          ),
        )}
        <button
          type="button"
          onClick={() => dialogRef.current?.showModal()}
          className="py-2 text-left text-muted hover:text-ink md:mt-6 md:pl-4"
        >
          Sign out
        </button>
      </nav>

      <dialog
        ref={dialogRef}
        aria-labelledby="sign-out-title"
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="m-auto w-[min(440px,calc(100vw-32px))] bg-bg p-0 text-ink shadow-2xl backdrop:bg-ink/30 backdrop:backdrop-blur-md"
      >
        <div className="p-7">
          <div className="flex items-start justify-between gap-4">
            <h2 id="sign-out-title" className="font-serif text-4xl">
              Sign out?
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => dialogRef.current?.close()}
              className="p-1 text-muted hover:text-ink"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <p className="mt-4 text-[13px] leading-relaxed text-ink/80">
            Are you sure you want to sign out of Eswear? Your cart and wishlist will be saved for next time.
          </p>
          <div className="mt-7 grid grid-cols-2 gap-2 text-[13px]">
            <button
              type="button"
              autoFocus
              onClick={() => dialogRef.current?.close()}
              className="border border-ink py-3.5 hover:bg-ink hover:text-white"
            >
              Cancel
            </button>
            <button type="button" onClick={handleSignOut} className="bg-ink py-3.5 text-white hover:bg-ink/85">
              Sign out
            </button>
          </div>
        </div>
      </dialog>
    </aside>
  );
}
