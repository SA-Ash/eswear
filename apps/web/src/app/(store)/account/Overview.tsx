"use client";

import Link from "next/link";
import { accountApi } from "@/lib/api/shop";
import { useApi } from "@/lib/content";
import { formatPrice } from "@/lib/catalog";
import { REFILL_ENABLED } from "@/lib/features";
import { orderDate, STATUS_LABEL } from "@/lib/orders";
import RefillCard, { ShipmentBanner } from "./RefillCard";
import ReorderButton from "./ReorderButton";
import { money, panelClass } from "./ui";

export default function Overview() {
  // One call for the drawer, recent orders and tips (T19). The Refill card keeps its own plan state.
  const overview = useApi(accountApi.overview);
  const drawer = overview?.drawer;
  const recent = overview === null ? [] : overview?.recentOrders;
  const tips = overview?.tips;

  return (
    <div className="space-y-16">
      <div className="space-y-4">
        {/* Refill Plan: switched off for now (lib/features.ts). */}
        {REFILL_ENABLED && <ShipmentBanner />}
        <div className={`grid gap-4 ${REFILL_ENABLED ? "lg:grid-cols-[1.6fr_1fr]" : ""}`}>
          {REFILL_ENABLED && <RefillCard />}
          <section className={`${panelClass} p-7`}>
            <p className="eyebrow !text-muted">Your drawer</p>
            <dl className="mt-8 grid grid-cols-2 gap-6 border-b border-line pb-6">
              <div>
                <dt className="sr-only">Pairs owned</dt>
                <dd className="font-serif text-4xl">{drawer ? drawer.pairsOwned : "–"}</dd>
                <dd className="mt-1 text-xs text-muted">Pairs owned</dd>
              </div>
              {REFILL_ENABLED ? (
                <div>
                  <dt className="sr-only">Saved on plan</dt>
                  <dd className="font-serif text-4xl">{drawer ? formatPrice(drawer.savedOnPlan / 100) : "–"}</dd>
                  <dd className="mt-1 text-xs text-muted">Saved on plan</dd>
                </div>
              ) : (
                <div>
                  <dt className="sr-only">Last delivery</dt>
                  <dd className="font-serif text-4xl">
                    {drawer?.lastDeliveredAt ? orderDate(drawer.lastDeliveredAt) : "–"}
                  </dd>
                  <dd className="mt-1 text-xs text-muted">Last delivery</dd>
                </div>
              )}
            </dl>
            {drawer && drawer.pairsOverAYear > 0 ? (
              <p className="mt-5 text-xs leading-relaxed text-accent">
                {drawer.pairsOverAYear === 1 ? "1 pair is" : `${drawer.pairsOverAYear} pairs are`} over 12 months
                old. Check the shielded panel for thinning and {REFILL_ENABLED ? "swap them out in your next box" : "replace them"}.
              </p>
            ) : (
              drawer && (
                <p className="mt-5 text-xs leading-relaxed text-muted">
                  {drawer.pairsOwned
                    ? "All your pairs are under a year old."
                    : "Your pairs show up here once they're delivered."}
                </p>
              )
            )}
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
        {recent?.length === 0 && <p className="py-8 text-xs text-muted">No orders yet.</p>}
        <ul>
          {(recent ?? []).map((o) => (
            <li
              key={o.id}
              className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 border-b border-line py-4 text-xs sm:grid-cols-[90px_110px_1fr_80px_80px_auto]"
            >
              <span className="font-mono">{o.number}</span>
              <span className="text-muted sm:text-ink">{orderDate(o.placedAt)}</span>
              <span className="col-span-2 sm:col-span-1">{o.summary}</span>
              <span>{money(o.total / 100)}</span>
              <span className={o.status === "delivered" ? "text-success" : ""}>{STATUS_LABEL[o.status]}</span>
              <span className="justify-self-end">
                <ReorderButton orderId={o.id} />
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
          {(tips ?? []).slice(0, 3).map((t, i) => (
            <Link key={t.id} href={`/account/tips#${t.slug}`} className="bg-surface p-6 transition-colors hover:bg-line/70">
              <p className="font-mono text-[10px] text-accent">{String(i + 1).padStart(2, "0")}</p>
              <h3 className="mt-3 font-serif text-2xl leading-tight">{t.title}</h3>
              <p className="mt-4 text-xs leading-relaxed text-ink/70">{t.summary}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
