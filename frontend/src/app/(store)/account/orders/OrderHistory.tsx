"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { ORDERS, formatDate, type Order, type OrderStatus } from "@/lib/account";
import { useProfile } from "@/lib/store";
import ReorderButton from "../ReorderButton";
import { Badge, PageHeading, chipClass, money } from "../ui";

const FILTERS: { id: string; label: string; match: (o: Order) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "refill", label: "Refill boxes", match: (o) => o.kind === "refill" },
  { id: "one-time", label: "One-time", match: (o) => o.kind === "one-time" },
  { id: "returns", label: "Returns", match: (o) => o.status === "returned" },
];

const STATUS: Record<OrderStatus, { label: string; className: string }> = {
  "in-transit": { label: "In transit", className: "text-ink" },
  delivered: { label: "Delivered", className: "text-success" },
  returned: { label: "Returned", className: "text-accent" },
};

export default function OrderHistory() {
  const profile = useProfile();
  const [filter, setFilter] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);

  const match = FILTERS.find((f) => f.id === filter)!.match;
  const active = ORDERS.filter((o) => o.status === "in-transit" && match(o));
  const past = ORDERS.filter((o) => o.status !== "in-transit" && match(o));

  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id));

  return (
    <div>
      <PageHeading
        title="Order history"
        subtitle={`${ORDERS.length} orders since ${profile.memberSince}`}
      >
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={chipClass(filter === f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </PageHeading>

      {active.map((o) => (
        <ActiveOrder key={o.id} order={o} />
      ))}

      {past.length === 0 && active.length === 0 ? (
        <p className="py-20 text-center text-sm text-muted">No orders here yet.</p>
      ) : past.length > 0 ? (
        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
              <tr className="border-b border-ink/70">
                <th className="pb-3 font-normal">Order</th>
                <th className="pb-3 font-normal">Date</th>
                <th className="pb-3 font-normal">Items</th>
                <th className="pb-3 font-normal">Total</th>
                <th className="pb-3 font-normal">Status</th>
                <th className="pb-3 font-normal">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {past.map((o) => (
                <Fragment key={o.id}>
                  <tr className={openId === o.id ? "" : "border-b border-line"}>
                    <td className="py-4 font-mono">#{o.id}</td>
                    <td className="py-4">{formatDate(o.date)}</td>
                    <td className="py-4">{o.summary}</td>
                    <td className="py-4">{money(o.total)}</td>
                    <td className={`py-4 ${STATUS[o.status].className}`}>{STATUS[o.status].label}</td>
                    <td className="py-4">
                      <div className="flex justify-end gap-4">
                        <ReorderButton order={o} />
                        <button
                          type="button"
                          aria-expanded={openId === o.id}
                          onClick={() => toggle(o.id)}
                          className="text-muted hover:text-ink"
                        >
                          {openId === o.id ? "Hide" : "Details"}
                        </button>
                      </div>
                    </td>
                  </tr>
                  {openId === o.id && (
                    <tr className="border-b border-line">
                      <td colSpan={6} className="pb-5">
                        <OrderDetails order={o} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function ActiveOrder({ order }: { order: Order }) {
  const [panel, setPanel] = useState<"track" | "invoice" | null>(null);
  const tracking = order.tracking!;
  const toggle = (p: "track" | "invoice") => setPanel((cur) => (cur === p ? null : p));

  return (
    <section className="mt-8 border border-ink p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <p>
          <span className="font-mono">#{order.id}</span>
          <span className="ml-3 text-muted">
            Placed {formatDate(order.date)} · {money(order.total)}
          </span>
        </p>
        <Badge>In transit</Badge>
      </div>

      <ol className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
        {tracking.steps.map((s) => (
          <li key={s.label} className={`border-t-2 pt-2 text-xs ${s.done ? "border-ink" : "border-line text-muted"}`}>
            <p>{s.label}</p>
            <p className="mt-1 text-[10px] text-muted">{s.date}</p>
          </li>
        ))}
      </ol>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 text-xs">
        <p>{order.summary}</p>
        <div className="flex gap-2">
          <button
            type="button"
            aria-expanded={panel === "track"}
            onClick={() => toggle("track")}
            className="border border-ink px-4 py-2.5 hover:bg-ink hover:text-white"
          >
            Track package
          </button>
          <button
            type="button"
            aria-expanded={panel === "invoice"}
            onClick={() => toggle("invoice")}
            className="border border-line px-4 py-2.5 hover:border-ink"
          >
            Invoice
          </button>
        </div>
      </div>

      {panel === "track" && (
        <p className="mt-5 border-t border-line pt-4 text-xs text-ink/80">
          {tracking.carrier} <span className="font-mono">{tracking.number}</span> · Out for delivery today,
          estimated by end of day {tracking.steps.at(-1)!.date.replace("Est. ", "")}.
        </p>
      )}
      {panel === "invoice" && (
        <div className="mt-5 border-t border-line pt-4">
          <OrderDetails order={order} />
        </div>
      )}
    </section>
  );
}

function OrderDetails({ order }: { order: Order }) {
  return (
    <div className="grid gap-6 bg-surface/60 p-5 text-xs sm:grid-cols-[1fr_auto]">
      <ul className="space-y-2">
        {order.lines.map((l) => (
          <li key={l.id} className="flex justify-between gap-6">
            <span>
              {l.qty} ×{" "}
              {l.href ? (
                <Link href={l.href} className="hover:underline">
                  {l.title}
                </Link>
              ) : (
                l.title
              )}
              <span className="text-muted"> · {l.detail}</span>
            </span>
            <span>{money(l.unitPrice * l.qty)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-6 border-t border-line pt-2">
          <span>Total incl. tax &amp; shipping</span>
          <span>{money(order.total)}</span>
        </li>
      </ul>
      <p className="text-muted sm:max-w-[220px]">Shipped to {order.shipTo}</p>
    </div>
  );
}
