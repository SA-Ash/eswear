"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const loginHref = (next: string, mode?: "signup") => {
  const params = new URLSearchParams({ next });
  if (mode) params.set("mode", mode);
  return `/login?${params}`;
};

// Signed-out "Log in" pill. Hover or keyboard focus opens a welcome panel
// with log in / sign up and shortcuts that need an account.
export default function GuestMenu() {
  const pathname = usePathname();
  const next = pathname === "/login" ? "/account" : pathname;

  const links = [
    { label: "Orders", href: loginHref("/account/orders") },
    { label: "Wishlist", href: "/wishlist" },
    { label: "Refill Plan", href: loginHref("/account/refill") },
    { label: "Help & contact", href: "/contact" },
  ];

  return (
    <div className="group relative">
      <Link
        href={loginHref(next)}
        aria-haspopup="true"
        className="flex items-center gap-1.5 rounded-full border border-ink/70 px-3 py-1.5 text-xs text-ink transition-colors hover:border-ink hover:bg-white group-focus-within:border-ink group-focus-within:bg-white"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
        </svg>
        Log in
      </Link>

      {/* pt-3 bridges the gap so the panel doesn't close on the way down */}
      <div className="invisible absolute right-0 top-full z-50 w-[300px] translate-y-1 pt-3 opacity-0 transition-[opacity,transform,visibility] duration-200 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
        <div className="border border-line bg-bg text-ink shadow-xl">
          <div className="p-5">
            <p className="font-serif text-[1.7rem] leading-tight">Welcome to SWEAR</p>
            <p className="mt-2 text-xs leading-relaxed text-ink/75">
              Log in to track orders, manage your Refill Plan and check out faster.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <Link href={loginHref(next)} className="bg-ink py-3 text-center text-white hover:bg-ink/85">
                Log in
              </Link>
              <Link
                href={loginHref(next, "signup")}
                className="border border-ink py-3 text-center hover:bg-ink hover:text-white"
              >
                Sign up
              </Link>
            </div>
          </div>
          <ul className="border-t border-line text-[13px]">
            {links.map((l) => (
              <li key={l.label}>
                <Link
                  href={l.href}
                  className="group/link flex items-center justify-between border-b border-line px-5 py-3 last:border-b-0 hover:bg-white/70"
                >
                  {l.label}
                  <span aria-hidden="true" className="text-muted transition-transform group-hover/link:translate-x-0.5">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
