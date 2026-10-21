"use client";

import Link from "next/link";
import { DRAWER, ORDERS, TIPS, formatDate } from "@/lib/account";
import { formatPrice } from "@/lib/catalog";
import RefillCard, { ShipmentBanner } from "./RefillCard";
import ReorderButton from "./ReorderButton";
import { money, panelClass } from "./ui";

const RECENT = ORDERS.filter((o) => o.status === "delivered").slice(0, 3);

export default function Overview() {
  return (
    <div className="space-y-16">
      <div className="space-y-4">
        <ShipmentBanner />
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <RefillCard />
          <section className={`${panelClass} p-7`}>
            <p className="eyebrow !text-muted">Your drawer</p>
            <dl className="mt-8 grid grid-cols-2 gap-6 border-b border-line pb-6">
              <div>
                <dt className="sr-only">Pairs owned</dt>
                <dd className="font-serif text-4xl">{DRAWER.pairsOwned}</dd>
                <dd className="mt-1 text-xs text-muted">Pairs owned</dd>
              </div>
              <div>
                <dt className="sr-only">Saved on plan</dt>
                <dd className="font-serif text-4xl">{formatPrice(DRAWER.savedOnPlan)}</dd>
                <dd className="mt-1 text-xs text-muted">Saved on plan</dd>
              </div>
            </dl>
            <p className="mt-5 text-xs leading-relaxed text-accent">
              {DRAWER.worn} pairs are over 12 months old. Check the shield panel for thinning and swap
              them out in your next box.
            </p>
          </section>
        </div>
      </div>

      <section>
        <div className="flex items-end justify-between border-b border-ink/70 pb-4">
          <h2 className="font-serif text-4xl">Recent orders</h2>
          <Link href="/account/orders" className="link-underline text-xs">
            All orders
          </Link>
        </div>
        <ul>
          {RECENT.map((o) => (
            <li
              key={o.id}
              className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 border-b border-line py-4 text-xs sm:grid-cols-[90px_110px_1fr_80px_80px_auto]"
            >
              <span className="font-mono">#{o.id}</span>
              <span className="text-muted sm:text-ink">{formatDate(o.date)}</span>
              <span className="col-span-2 sm:col-span-1">{o.summary.replace("Refill box · ", "")}</span>
              <span>{money(o.total)}</span>
              <span className="text-success">Delivered</span>
              <span className="justify-self-end">
                <ReorderButton order={o} />
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="font-serif text-4xl">Exposure tips</h2>
          <Link href="/account/tips" className="text-xs text-muted hover:text-ink">
            Small habits that pair with your briefs
          </Link>
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {TIPS.slice(0, 3).map((t, i) => (
            <Link key={t.id} href="/account/tips" className="bg-surface p-6 transition-colors hover:bg-line/70">
              <p className="font-mono text-[10px] text-accent">{String(i + 1).padStart(2, "0")}</p>
              <h3 className="mt-3 font-serif text-2xl leading-tight">{t.title}</h3>
              <p className="mt-4 text-xs leading-relaxed text-ink/70">{t.body}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
