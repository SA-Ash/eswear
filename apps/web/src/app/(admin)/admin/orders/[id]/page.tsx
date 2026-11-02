"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useMe } from "@/components/admin/AdminShell";
import {
  Button,
  Card,
  Field,
  inputClass,
  Loading,
  Notice,
  PageHeader,
  StatusBadge,
  SuperOnlyNote,
} from "@/components/admin/ui";
import { adminApi, type OrderRow, rupees, STATUS_LABEL, useAdmin, when } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type OrderDetail = OrderRow & {
  items: {
    title: string;
    detail: string;
    qty: number;
    pieces: number;
    skus: string[];
    totalPaise?: number;
    mrpPaise?: number;
  }[];
  address: {
    name: string;
    phone: string;
    line1: string;
    line2: string;
    city: string;
    state: string;
    pin: string;
  };
  contact: { email: string | null; phone: string };
  delivery: { method: string; eta: string | null };
  shipment: {
    awb: string | null;
    courier: string | null;
    trackingUrl: string | null;
    status: string | null;
  } | null;
  invoiceNumber: string | null;
  timeline: { status: string; at: string; note: string | null }[];
  totals?: {
    mrp: number;
    saleOff: number;
    planOff: number;
    couponOff: number;
    delivery: number;
    codFee: number;
    storeCredit: number;
    total: number;
    refunded: number;
  };
  coupon?: { code: string; discount: number } | null;
  payments?: {
    id: string;
    status: string;
    method: string | null;
    display: string | null;
    amountPaise: number;
    razorpayPaymentId: string | null;
    refunds: { amountPaise: number; status: string; reason: string; at: string }[];
  }[];
};

export default function AdminOrder() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const { data: o, error, loading, reload } = useAdmin<OrderDetail>(`/orders/${id}`);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [refund, setRefund] = useState({ amount: "", reason: "" });

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "ok", text: ok });
      reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  if (loading && !o) return <Loading />;
  if (error || !o) return <Notice kind="error">{error ?? "Order not found"}</Notice>;

  const a = o.address;
  const canRetry = ["paid", "processing"].includes(o.status) && !o.shipment?.awb;
  const refundable = o.totals ? o.totals.total - o.totals.refunded : 0;

  return (
    <>
      <Link href="/admin/orders" className="text-[12px] text-muted hover:text-ink">
        ← All orders
      </Link>
      <PageHeader
        title={o.number}
        sub={`Placed ${when(o.placedAt)} · ${o.delivery.method} delivery${o.delivery.eta ? ` · ETA ${o.delivery.eta}` : ""}`}
        action={<StatusBadge status={o.status} />}
      />
      {msg && (
        <div className="mb-4">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <Card title="Items">
            <ul className="divide-y divide-line">
              {o.items.map((l, i) => (
                <li key={i} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-[14px]">
                      {l.qty > 1 && `${l.qty} × `}
                      {l.title}
                    </p>
                    <p className="text-[12px] text-muted">{l.detail}</p>
                    <p className="mt-1 font-mono text-[10px] text-muted">{l.skus.join(" · ")}</p>
                  </div>
                  <div className="text-right text-[13px]">
                    <p>{l.pieces} pc</p>
                    {l.totalPaise !== undefined && <p className="text-muted">{rupees(l.totalPaise)}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          {o.totals ? (
            <Card title="Payment">
              <dl className="space-y-1.5 text-[13px]">
                {[
                  ["MRP", o.totals.mrp],
                  ["Sale discount", -o.totals.saleOff],
                  ["Pack / plan discount", -o.totals.planOff],
                  [`Coupon${o.coupon ? ` ${o.coupon.code}` : ""}`, -o.totals.couponOff],
                  ["Store credit", -o.totals.storeCredit],
                  ["Delivery", o.totals.delivery],
                  ["COD fee", o.totals.codFee],
                ]
                  .filter(([, v]) => v !== 0)
                  .map(([k, v]) => (
                    <div key={k as string} className="flex justify-between">
                      <dt className="text-muted">{k}</dt>
                      <dd>{rupees(v as number)}</dd>
                    </div>
                  ))}
                <div className="flex justify-between border-t border-line pt-2 text-[15px]">
                  <dt>Total</dt>
                  <dd className="font-medium">{rupees(o.totals.total)}</dd>
                </div>
                {o.totals.refunded > 0 && (
                  <div className="flex justify-between text-accent">
                    <dt>Refunded</dt>
                    <dd>−{rupees(o.totals.refunded)}</dd>
                  </div>
                )}
              </dl>
              {o.payments?.map((p) => (
                <div key={p.id} className="mt-4 rounded-lg bg-surface/50 p-3 text-[12px]">
                  <div className="flex justify-between">
                    <span>{p.display ?? p.method ?? "Payment"}</span>
                    <StatusBadge status={p.status} label={p.status.replace("_", " ")} />
                  </div>
                  <p className="mt-1 font-mono text-[10px] text-muted">{p.razorpayPaymentId ?? "—"}</p>
                  {p.refunds.map((r, i) => (
                    <p key={i} className="mt-1 text-muted">
                      Refund {rupees(r.amountPaise)} · {r.status} · {r.reason}
                    </p>
                  ))}
                </div>
              ))}
              {refundable > 0 && (
                <form
                  className="mt-4 space-y-3 border-t border-line pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const paise = Math.round(Number(refund.amount) * 100);
                    if (!window.confirm(`Refund ${rupees(paise)} to the customer through Razorpay?`)) return;
                    void act(
                      () =>
                        adminApi.post(`/orders/${o.id}/refund`, {
                          amountPaise: paise,
                          reason: refund.reason,
                        }),
                      "Refund started. Razorpay confirms it in a few minutes.",
                    );
                  }}
                >
                  <p className="text-[12px] font-medium">Refund (up to {rupees(refundable)})</p>
                  <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                    <Field label="Amount (₹)">
                      <input
                        type="number"
                        min={1}
                        max={refundable / 100}
                        step="1"
                        required
                        value={refund.amount}
                        onChange={(e) => setRefund({ ...refund, amount: e.target.value })}
                        className={inputClass}
                      />
                    </Field>
                    <Field label="Reason">
                      <input
                        required
                        minLength={3}
                        value={refund.reason}
                        onChange={(e) => setRefund({ ...refund, reason: e.target.value })}
                        className={inputClass}
                        placeholder="Damaged in transit"
                      />
                    </Field>
                  </div>
                  <Button type="submit" variant="danger" disabled={busy}>
                    Refund
                  </Button>
                </form>
              )}
            </Card>
          ) : (
            <SuperOnlyNote />
          )}

          <Card title="Timeline">
            <ol className="space-y-3">
              {[...o.timeline].reverse().map((t, i) => (
                <li key={i} className="flex gap-3 text-[13px]">
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i === 0 ? "bg-accent" : "bg-line"}`}
                  />
                  <div>
                    <p>{STATUS_LABEL[t.status] ?? t.status}</p>
                    <p className="text-[11px] text-muted">
                      {when(t.at)}
                      {t.note ? ` · ${t.note}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Customer">
            <p className="text-[14px]">{a.name}</p>
            <p className="mt-1 text-[13px]">
              <a href={`tel:${o.contact.phone}`} className="underline-offset-2 hover:underline">
                {o.contact.phone}
              </a>
            </p>
            {o.contact.email && <p className="text-[13px] text-muted">{o.contact.email}</p>}
          </Card>
          <Card title="Ship to">
            <address className="text-[13px] not-italic leading-relaxed">
              {a.name}
              <br />
              {a.line1}
              {a.line2 && (
                <>
                  <br />
                  {a.line2}
                </>
              )}
              <br />
              {a.city}, {a.state} {a.pin}
              <br />
              {a.phone}
            </address>
          </Card>
          <Card title="Shipment">
            {o.shipment?.awb ? (
              <div className="space-y-1 text-[13px]">
                <p>{o.shipment.courier}</p>
                <p className="font-mono text-[12px]">AWB {o.shipment.awb}</p>
                {o.shipment.status && <p className="text-muted">{o.shipment.status}</p>}
                {o.shipment.trackingUrl && (
                  <a
                    href={o.shipment.trackingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[12px] underline"
                  >
                    Track parcel
                  </a>
                )}
              </div>
            ) : (
              <p className="text-[13px] text-muted">Not booked with Shiprocket yet.</p>
            )}
            {canRetry && (
              <Button
                variant="ghost"
                className="mt-3"
                disabled={busy}
                onClick={() =>
                  void act(
                    () => adminApi.post(`/orders/${o.id}/retry-shipment`),
                    "Shipment booking queued. Refresh in a minute.",
                  )
                }
              >
                Retry Shiprocket booking
              </Button>
            )}
          </Card>
          {o.invoiceNumber && (
            <Card title="Invoice">
              <p className="font-mono text-[12px]">{o.invoiceNumber}</p>
            </Card>
          )}
          {me.role !== "super_admin" && (
            <p className="text-[11px] text-muted">Refunds are done by a super admin.</p>
          )}
        </div>
      </div>
    </>
  );
}
