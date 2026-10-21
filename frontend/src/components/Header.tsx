"use client";

import Link from "next/link";
import GuestMenu from "./GuestMenu";
import Logo from "./Logo";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { initials, useCart, useProfile, useSignedIn, useWishlist } from "@/lib/store";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/shop", label: "Shop" },
  { href: "/science", label: "Technology" },
  { href: "/reviews", label: "Reviews" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

function SearchIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

// Icon link with a small count badge in the top-right corner.
function IconLink({
  href,
  label,
  count,
  active,
  children,
}: {
  href: string;
  label: string;
  count: number;
  active: boolean;
  children: React.ReactNode;
}) {
  // Re-key the badge each time the count changes so the pop animation replays.
  const [prev, setPrev] = useState(count);
  const [bumps, setBumps] = useState(0);
  if (count !== prev) {
    setPrev(count);
    setBumps((b) => b + 1);
  }

  return (
    <Link
      href={href}
      aria-label={`${label} (${count})`}
      className={`relative p-1 transition-colors hover:text-ink ${active ? "text-ink" : ""}`}
    >
      {children}
      <span
        key={bumps}
        className={`absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-ink px-1 text-[9px] leading-none text-white ${
          bumps ? "animate-badge-pop" : ""
        }`}
      >
        {count}
      </span>
    </Link>
  );
}

export default function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { count } = useCart();
  const wishlist = useWishlist();
  const profile = useProfile();
  const signedIn = useSignedIn();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const isActive = (href: string) => {
    if (href === "/shop") return pathname.startsWith("/shop") || pathname.startsWith("/products");
    if (href.includes("#")) return false;
    return pathname === href;
  };


  function search(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/shop?${new URLSearchParams({ q })}` : "/shop");
    setOpen(false);
  }

  const searchField = (
    <form role="search" onSubmit={search} className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
        <SearchIcon />
      </span>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search briefs, sizes, science"
        aria-label="Search"
        className="h-8 w-full rounded-full border border-line bg-white/70 pl-8 pr-3 text-xs placeholder:text-muted focus:border-ink focus:outline-none"
      />
    </form>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/95 backdrop-blur">
      <div className="mx-auto grid h-[72px] max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center px-6 text-[13px] md:px-14">
        <nav className="hidden items-center gap-6 text-ink/80 lg:flex">
          {NAV.map((n) => (
            <Link
              key={n.label}
              href={n.href}
              aria-current={isActive(n.href) ? "page" : undefined}
              className="nav-link"
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <button
          className="justify-self-start lg:hidden"
          aria-label="Menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
            <path d="M3 7h18M3 12h18M3 17h18" />
          </svg>
        </button>

        <Logo preload className="h-7 sm:h-[30px]" />

        <div className="flex items-center justify-end gap-4 text-ink/80 lg:gap-5">
          <div className="hidden w-[210px] xl:block">{searchField}</div>
          <IconLink href="/wishlist" label="Wishlist" count={wishlist.length} active={pathname === "/wishlist"}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8.1 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.8 1.2-1.7 2.8-2.8 4.8-2.8 3.6 0 5.7 3.6 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z" />
            </svg>
          </IconLink>
          <IconLink href="/cart" label="Cart" count={count} active={pathname === "/cart"}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M5 8h14l-1 12.5H6L5 8Z" />
              <path d="M9 10V6.5a3 3 0 0 1 6 0V10" />
            </svg>
          </IconLink>
          {signedIn ? (
            <Link
              href="/account"
              aria-label="Account"
              className={`flex items-center gap-2 rounded-full border p-0.5 transition-colors sm:pr-3.5 ${
                pathname.startsWith("/account") ? "border-ink" : "border-line hover:border-ink"
              }`}
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink text-[10px] font-medium text-white">
                {initials(profile)}
              </span>
              <span className="hidden text-xs text-ink sm:inline">{profile.firstName}</span>
            </Link>
          ) : (
            <GuestMenu />
          )}
        </div>
      </div>

      {open && (
        <nav className="flex flex-col items-start gap-4 border-t border-line px-6 py-5 text-sm text-ink/70 lg:hidden">
          {/* Tablet already has the search row below the header; only phones need it here. */}
          <div className="w-full md:hidden">{searchField}</div>
          {/* Same treatment as the desktop nav: current page dark + underlined, smooth underline on hover. */}
          {[...NAV, { href: "/account", label: "Account" }].map((n) => (
            <Link
              key={n.label}
              href={n.href}
              onClick={() => setOpen(false)}
              aria-current={
                (n.href === "/account" ? pathname.startsWith("/account") : isActive(n.href)) ? "page" : undefined
              }
              className="nav-link"
            >
              {n.label}
            </Link>
          ))}
        </nav>
      )}
      <div className="hidden border-t border-line px-6 py-3 md:block md:px-14 xl:hidden">{searchField}</div>
    </header>
  );
}
