"use client";

import { REFILL_ENABLED } from "@/lib/features";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useState } from "react";
import { RETURN_REASONS, type OrderDetail, type OrderStatus, type OrderSummary } from "@eswear/shared";
import { errorMessage } from "@/lib/api/client";
import { ordersApi } from "@/lib/api/shop";
import { orderDate, STATUS_LABEL } from "@/lib/orders";
import { useProfile } from "@/lib/store";
import ReorderButton from "../ReorderButton";
import { Badge, PageHeading, chipClass, money } from "../ui";

const ALL_FILTERS = [
  { id: "all", label: "All" },
  { id: "refill", label: "Refill boxes" },
  { id: "one_time", label: "One-time" },
  { id: "returns", label: "Returns" },
] as const;
type Filter = (typeof ALL_FILTERS)[number]["id"];
// "Refill boxes" only while the Refill Plan is on (lib/features.ts).
const FILTERS = ALL_FILTERS.filter((f) => REFILL_ENABLED || f.id !== "refill");

/** On their way: shown as cards with a tracking strip. */
const ACTIVE: OrderStatus[] = ["paid", "processing", "shipped", "out_for_delivery"];
const STEPS: { status: OrderStatus; label: string }[] = [
  { status: "paid", label: "Ordered" },
  { status: "shipped", label: "Shipped" },
  { status: "out_for_delivery", label: "Out for delivery" },
  { status: "delivered", label: "Delivered" },
];

const statusClass = (s: OrderStatus) =>
  s === "delivered" ? "text-success" : s === "returned" || s === "partially_returned" || s === "cancelled" ? "text-accent" : "text-ink";

const REASON_LABEL: Record<(typeof RETURN_REASONS)[number], string> = {
  too_small: "Too small",
  too_large: "Too large",
  not_comfortable: "Not comfortable",
  quality: "Quality issue",
  changed_mind: "Changed my mind",
  other: "Other",
};

const rupees = (p: number) => money(p / 100);

export default function OrderHistory() {
  const profile = useProfile();
  const deepLink = useSearchParams().get("order");
  const [filter, setFilter] = useState<Filter>("all");
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(deepLink);

  // Bumped after a return or reorder to reload the list.
  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let current = true;
    ordersApi.list(filter, 1, 50).then(
      (page) => {
        if (!current) return;
        setOrders(page.items);
        setTotal(page.total);
        setError(null);
      },
      (err) => current && setError(errorMessage(err)),
    );
    return () => {
      current = false;
    };
  }, [filter, version]);

  const active = (orders ?? []).filter((o) => ACTIVE.includes(o.status));
  const past = (orders ?? []).filter((o) => !ACTIVE.includes(o.status));
  const toggle = (id: string) => setOpenId((cur) => (cur === id ? null : id));

  return (
    <div>
      <PageHeading
        title="Order history"
        subtitle={orders ? `${total} ${total === 1 ? "order" : "orders"}${profile.memberSince ? ` since ${profile.memberSince}` : ""}` : " "}
      >
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={chipClass(filter === f.id)}>
              {f.label}
            </button>
          ))}
        </div>
      </PageHeading>

      {error && <p className="mt-6 text-xs text-accent">{error}</p>}
      {!orders && !error && <div className="mt-8 min-h-[200px]" aria-busy="true" />}

      {active.map((o) => (
        <ActiveOrder key={o.id} order={o} open={openId === o.id} onToggle={() => toggle(o.id)} onChanged={load} />
      ))}

      {orders && past.length === 0 && active.length === 0 ? (
        <div className="py-20 text-center">
          <p className="text-sm text-muted">No orders here yet.</p>
          <Link href="/shop" className="link-underline mt-4 inline-block text-[13px]">
            Shop boxer briefs
          </Link>
        </div>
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
                    <td className="py-4 font-mono">{o.number}</td>
                    <td className="py-4">{orderDate(o.placedAt)}</td>
                    <td className="py-4">{o.summary}</td>
                    <td className="py-4">{rupees(o.total)}</td>
                    <td className={`py-4 ${statusClass(o.status)}`}>{STATUS_LABEL[o.status]}</td>
                    <td className="py-4">
                      <div className="flex justify-end gap-4">
                        <ReorderButton orderId={o.id} />
                        <button type="button" aria-expanded={openId === o.id} onClick={() => toggle(o.id)} className="text-muted hover:text-ink">
                          {openId === o.id ? "Hide" : "Details"}
                        </button>
                      </div>
                    </td>
                  </tr>
                  {openId === o.id && (
                    <tr className="border-b border-line">
                      <td colSpan={6} className="pb-5">
                        <OrderDetails orderId={o.id} onChanged={load} />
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

function ActiveOrder({ order, open, onToggle, onChanged }: { order: OrderSummary; open: boolean; onToggle: () => void; onChanged: () => void }) {
  const reached = (s: OrderStatus) => {
    const order_: OrderStatus[] = ["paid", "processing", "shipped", "out_for_delivery", "delivered"];
    return order_.indexOf(order.status) >= order_.indexOf(s);
  };
  return (
    <section className="mt-8 border border-ink p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <p>
          <span className="font-mono">{order.number}</span>
          <span className="ml-3 text-muted">
            Placed {orderDate(order.placedAt)} · {rupees(order.total)}
          </span>
        </p>
        <Badge>{STATUS_LABEL[order.status]}</Badge>
      </div>

      <ol className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
        {STEPS.map((s) => (
          <li key={s.label} className={`border-t-2 pt-2 text-xs ${reached(s.status) ? "border-ink" : "border-line text-muted"}`}>
            <p>{s.label}</p>
          </li>
        ))}
      </ol>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 text-xs">
        <p>{order.summary}</p>
        <button type="button" aria-expanded={open} onClick={onToggle} className="border border-ink px-4 py-2.5 hover:bg-ink hover:text-white">
          {open ? "Hide details" : "Track & details"}
        </button>
      </div>
      {open && (
        <div className="mt-5 border-t border-line pt-4">
          <OrderDetails orderId={order.id} onChanged={onChanged} />
        </div>
      )}
    </section>
  );
}

function OrderDetails({ orderId, onChanged }: { orderId: string; onChanged: () => void }) {
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);

  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);
  useEffect(() => {
    let current = true;
    ordersApi.detail(orderId).then(
      (o) => current && setOrder(o),
      (err) => current && setError(errorMessage(err)),
    );
    return () => {
      current = false;
    };
  }, [orderId, version]);

  async function invoice() {
    try {
      const { url } = await ordersApi.invoice(orderId);
      window.open(url, "_blank", "noopener");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (error) return <p className="p-5 text-xs text-accent">{error}</p>;
  if (!order) return <div className="min-h-[120px] bg-surface/60" aria-busy="true" />;
  const a = order.shippingAddress;

  return (
    <div className="space-y-5 bg-surface/60 p-5 text-xs">
      <div className="grid gap-6 sm:grid-cols-[1fr_auto]">
        <ul className="space-y-2">
          {order.items.map((l) => (
            <li key={l.lineId} className="flex justify-between gap-6">
              <span>
                {l.qty} ×{" "}
                {l.slug !== "wash-bag" ? (
                  <Link href={`/products/${l.slug}?color=${l.picks[0]?.color ?? ""}`} className="hover:underline">
                    {l.title}
                  </Link>
                ) : (
                  l.title
                )}
                {l.detail && <span className="text-muted"> · {l.detail}</span>}
              </span>
              <span>{rupees(l.total)}</span>
            </li>
          ))}
          {order.totals.delivery + order.totals.codFee > 0 && (
            <li className="flex justify-between gap-6 text-muted">
              <span>Delivery{order.totals.codFee ? " & COD fee" : ""}</span>
              <span>{rupees(order.totals.delivery + order.totals.codFee)}</span>
            </li>
          )}
          <li className="flex justify-between gap-6 border-t border-line pt-2">
            <span>Total incl. GST · {order.payment.display}</span>
            <span>{rupees(order.totals.total)}</span>
          </li>
          {order.totals.refunded > 0 && (
            <li className="flex justify-between gap-6 text-success">
              <span>Refunded</span>
              <span>−{rupees(order.totals.refunded)}</span>
            </li>
          )}
        </ul>
        <div className="space-y-3 text-muted sm:max-w-[240px]">
          <p>
            Shipping to {a.name}, {a.line1}, {a.city} {a.pin}
          </p>
          {order.shipment?.awb && (
            <p>
              {order.shipment.courier ?? "Courier"} · <span className="font-mono">{order.shipment.awb}</span>
              {order.shipment.trackingUrl && (
                <>
                  {" · "}
                  <a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer" className="link-underline text-ink">
                    Track
                  </a>
                </>
              )}
            </p>
          )}
          {order.delivery.etaLabel && !["delivered", "returned", "partially_returned"].includes(order.status) && <p>Expected {order.delivery.etaLabel}</p>}
          <div className="flex flex-wrap gap-4 text-ink">
            <button type="button" onClick={() => void invoice()} className="link-underline">
              {order.invoice ? "Download invoice" : "Invoice"}
            </button>
            {order.returnable.length > 0 && !returning && (
              <button type="button" onClick={() => setReturning(true)} className="link-underline">
                Return items
              </button>
            )}
          </div>
          {order.returnableUntil && <p className="text-[11px]">60-night trial until {orderDate(order.returnableUntil)}</p>}
        </div>
      </div>

      <ol className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3 text-[11px] text-muted">
        {order.timeline.map((e, i) => (
          <li key={i}>
            {STATUS_LABEL[e.status as OrderStatus] ?? e.status} · {orderDate(e.at)}
          </li>
        ))}
      </ol>

      {order.returns.length > 0 && (
        <ul className="space-y-1 border-t border-line pt-3">
          {order.returns.map((r) => (
            <li key={r.id} className="flex flex-wrap justify-between gap-3">
              <span>
                <span className="font-mono">{r.number}</span> · {r.items.map((i) => `${i.qty} × ${i.title}`).join(", ")}
              </span>
              <span className={r.status === "refunded" ? "text-success" : "text-ink/80"}>
                {r.status === "refunded"
                  ? `Refunded ${rupees(r.refund?.amount ?? 0)} ${r.refund?.to === "store_credit" ? "as store credit" : "to your payment method"}`
                  : r.status === "pickup_scheduled"
                    ? "Pickup booked"
                    : r.status === "received"
                      ? "Received · refund processing"
                      : "Requested"}
              </span>
            </li>
          ))}
        </ul>
      )}

      {returning && (
        <ReturnForm
          order={order}
          onCancel={() => setReturning(false)}
          onDone={() => {
            setReturning(false);
            load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function ReturnForm({ order, onCancel, onDone }: { order: OrderDetail; onCancel: () => void; onDone: () => void }) {
  const cashOnly = order.payment.method === "cod" || order.payment.method === "store_credit";
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<(typeof RETURN_REASONS)[number]>("too_small");
  const [comment, setComment] = useState("");
  const [refundTo, setRefundTo] = useState<"original" | "store_credit">(cashOnly ? "store_credit" : "original");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const key = (r: { lineId: string; sku: string }) => `${r.lineId}|${r.sku}`;
  const titleOf = (r: { lineId: string; sku: string }) => {
    const line = order.items.find((l) => l.lineId === r.lineId);
    const pick = line?.picks.find((p) => p.sku === r.sku);
    return `${line?.name ?? line?.title ?? ""}${pick && line?.slug !== "wash-bag" ? ` · ${pick.colorName} · ${pick.size}` : ""}`;
  };
  const chosen = order.returnable.filter((r) => (qty[key(r)] ?? 0) > 0);

  async function submit() {
    if (!chosen.length) return setError("Choose at least one item");
    setBusy(true);
    setError(null);
    try {
      await ordersApi.requestReturn(order.id, {
        items: chosen.map((r) => ({ lineId: r.lineId, sku: r.sku, qty: qty[key(r)]! })),
        reason,
        comment: comment.trim() || undefined,
        refundTo,
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 border-t border-line pt-4">
      <p className="font-serif text-xl">Return items</p>
      <ul className="space-y-2">
        {order.returnable.map((r) => (
          <li key={key(r)} className="flex items-center justify-between gap-4">
            <span>{titleOf(r)}</span>
            <select
              aria-label={`Quantity to return of ${titleOf(r)}`}
              value={qty[key(r)] ?? 0}
              onChange={(e) => setQty((q) => ({ ...q, [key(r)]: Number(e.target.value) }))}
              className="border border-line bg-white/60 px-2 py-1.5"
            >
              {Array.from({ length: r.qty + 1 }, (_, i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          Reason
          <select value={reason} onChange={(e) => setReason(e.target.value as typeof reason)} className="mt-1.5 w-full border border-line bg-white/60 px-2 py-2">
            {RETURN_REASONS.map((r) => (
              <option key={r} value={r}>
                {REASON_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Anything to add? <span className="text-muted">(optional)</span>
          <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} className="mt-1.5 w-full border border-line bg-white/60 px-2 py-2" />
        </label>
      </div>
      <fieldset className="flex flex-wrap gap-4">
        <legend className="sr-only">Refund to</legend>
        {!cashOnly && (
          <label className="flex items-center gap-2">
            <input type="radio" checked={refundTo === "original"} onChange={() => setRefundTo("original")} className="accent-ink" />
            Refund to {order.payment.display}
          </label>
        )}
        <label className="flex items-center gap-2">
          <input type="radio" checked={refundTo === "store_credit"} onChange={() => setRefundTo("store_credit")} className="accent-ink" />
          SWEAR store credit{cashOnly ? " (cash on delivery orders)" : ""}
        </label>
      </fieldset>
      <p className="text-muted">A courier collects them from {order.shippingAddress.city}. Worn is fine: that&apos;s the trial.</p>
      {error && <p className="text-accent">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => void submit()} disabled={busy} className="bg-ink px-5 py-3 text-white hover:bg-ink/85 disabled:bg-ink/70">
          {busy ? "Requesting…" : "Request return"}
        </button>
        <button type="button" onClick={onCancel} className="border border-line px-5 py-3 hover:border-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}
