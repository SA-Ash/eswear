"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { SearchResult } from "@eswear/shared";
import { contentApi } from "@/lib/content";

function SearchIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

/** Header search: live products / tips / FAQs from `GET /search` (debounced). Enter opens the shop. */
export default function HeaderSearch({ onNavigate }: { onNavigate?: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      contentApi.search(q).then(
        (r) => current && setResult(r),
        () => current && setResult({ q, products: [], tips: [], faqs: [] }),
      );
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const shown = open && q.length >= 2 && result?.q === q ? result : null;
  const empty = shown && !shown.products.length && !shown.tips.length && !shown.faqs.length;

  function done() {
    setOpen(false);
    setQuery("");
    onNavigate?.();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    router.push(q ? `/shop?${new URLSearchParams({ q })}` : "/shop");
    done();
  }

  return (
    <div ref={box} className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <form role="search" onSubmit={submit} className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
          <SearchIcon />
        </span>
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="Search briefs, sizes, science"
          aria-label="Search"
          className="h-8 w-full rounded-full border border-line bg-white/70 pl-8 pr-3 text-xs placeholder:text-muted focus:border-ink focus:outline-none"
        />
      </form>

      {shown && (
        <div className="absolute right-0 top-full z-50 mt-2 max-h-[70vh] w-full min-w-[300px] overflow-y-auto border border-line bg-bg p-4 text-xs shadow-lg">
          {empty && <p className="text-muted">No results for “{shown.q}”.</p>}
          {shown.products.length > 0 && (
            <Group title="Products">
              {shown.products.map((p) => (
                <li key={p.slug}>
                  <Link href={p.href} onClick={done} className="flex justify-between gap-3 py-1.5 hover:underline">
                    <span>{p.name}</span>
                    {p.inseam && <span className="text-muted">{p.inseam}&quot; inseam</span>}
                  </Link>
                </li>
              ))}
            </Group>
          )}
          {shown.tips.length > 0 && (
            <Group title="Exposure tips">
              {shown.tips.map((t) => (
                <li key={t.slug}>
                  <Link href={`/account/tips#${t.slug}`} onClick={done} className="block py-1.5 hover:underline">
                    {t.title}
                  </Link>
                </li>
              ))}
            </Group>
          )}
          {shown.faqs.length > 0 && (
            <Group title="Questions">
              {shown.faqs.map((f) => (
                <li key={f.id}>
                  <Link
                    href={f.page === "science" ? "/science#questions" : "/contact"}
                    onClick={done}
                    className="block py-1.5 hover:underline"
                  >
                    {f.question}
                  </Link>
                </li>
              ))}
            </Group>
          )}
        </div>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-3 last:mb-0">
      <p className="eyebrow !text-muted mb-1">{title}</p>
      <ul>{children}</ul>
    </section>
  );
}
