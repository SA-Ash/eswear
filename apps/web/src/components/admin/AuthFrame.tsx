import type { ReactNode } from "react";

/** The two-column frame of the portal's public pages (sign in, links, passwords). */
export default function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-ink p-12 text-white lg:flex">
        <p className="font-serif text-3xl">ØSwear</p>
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-white/50">Staff portal</p>
          <p className="mt-4 max-w-sm font-serif text-5xl leading-[1.05]">
            Orders, stock and reviews in one place.
          </p>
        </div>
        <p className="text-[12px] text-white/40">For the eShieldz team only. Every change is logged.</p>
      </div>
      <div className="flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-sm space-y-5">
          <p className="font-serif text-2xl lg:hidden">ØSwear</p>
          {children}
        </div>
      </div>
    </div>
  );
}

export function AuthHeading({ title, sub }: { title: string; sub?: ReactNode }) {
  return (
    <div>
      <h1 className="font-serif text-4xl">{title}</h1>
      {sub && <p className="mt-2 text-[13px] text-muted">{sub}</p>}
    </div>
  );
}
