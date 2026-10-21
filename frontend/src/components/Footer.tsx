"use client";

import Link from "next/link";
import { useState } from "react";
import Logo from "./Logo";

const COLUMNS = [
  {
    title: "Shop",
    links: [
      { label: "Boxer briefs", href: "/shop" },
      { label: "3-packs", href: "/shop?pack=3-pack" },
      { label: "Refill Plan", href: "/shop?pack=refill" },
    ],
  },
  {
    title: "Learn",
    links: [
      { label: "The Science", href: "/science" },
      { label: "Lab reports", href: "/science#lab-results" },
      { label: "FAQ", href: "/science#questions" },
    ],
  },
  {
    title: "Help",
    links: [
      { label: "Shipping", href: "/contact" },
      { label: "Returns", href: "/contact" },
      { label: "Contact", href: "/contact" },
    ],
  },
];

export default function Footer() {
  const [joined, setJoined] = useState(false);

  return (
    <footer className="mt-auto bg-footer text-white">
      <div className="mx-auto max-w-[1440px] px-6 pb-12 pt-20 md:px-14">
        <div className="grid gap-12 md:grid-cols-[2fr_1fr_1fr_1fr]">
          <div className="max-w-sm">
            <Logo className="text-4xl" />
            {joined ? (
              <p className="mt-8 text-sm text-white/70">Thanks — you&apos;re on the list.</p>
            ) : (
              <form
                className="mt-8 flex border-b border-white/30 pb-3 text-sm"
                onSubmit={(e) => {
                  e.preventDefault();
                  setJoined(true);
                }}
              >
                <input
                  type="email"
                  required
                  placeholder="Email address"
                  aria-label="Email address"
                  className="flex-1 bg-transparent placeholder:text-white/70 focus:outline-none"
                />
                <button type="submit" className="hover:text-white/70">
                  Join
                </button>
              </form>
            )}
          </div>
          {COLUMNS.map((col) => (
            <div key={col.title} className="text-sm">
              <p className="mb-5">{col.title}</p>
              <ul className="space-y-4 text-white/60">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="hover:text-white">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-16 text-xs text-white/50">© 2026 Eswear</p>
      </div>
    </footer>
  );
}
