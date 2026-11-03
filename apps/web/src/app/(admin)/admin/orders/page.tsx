"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useMe } from "@/components/admin/AdminShell";
import { Empty, inputClass, Loading, Notice, PageHeader, Pager, StatusBadge } from "@/components/admin/ui";
import { type OrderRow, type Page, rupees, useAdmin, when } from "@/lib/admin/api";

const TABS = [
  { id: "", label: "All" },
  { id: "to_ship", label: "To ship" },
  { id: "in_transit", label: "On the way" },
  { id: "delivered", label: "Delivered" },
  { id: "cancelled", label: "Cancelled" },
];

export default function AdminOrders() {
  return (
    <Suspense fallback={<Loading />}>
      <OrdersView />
    </Suspense>
  );
}

function OrdersView() {
  const me = useMe();
  const isSuper = me.role === "super_admin";
  // Dashboard links pass ?status=…
  const [status, setStatus] = useState(useSearchParams().get("status") ?? "");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const qs = new URLSearchParams({
    page: String(page),
    ...(status ? { status } : {}),
    ...(search ? { q: search } : {}),
  });
  const { data, error, loading } = useAdmin<Page<OrderRow>>(`/orders?${qs}`);

  function pick(id: string) {
    setStatus(id);
    setPage(1);
    window.history.replaceState(null, "", id ? `?status=${id}` : "/admin/orders");
  }

  return (
    <>
      <PageHeader
        title="Orders"
        sub="Search by order number, name, phone or AWB."
        action={
          <div className="flex gap-2">
            {/* A plain link: the browser downloads the CSV with the portal cookie. */}
            <a
              href={`/api/v1/admin/orders/export?${new URLSearchParams({
                ...(status ? { status } : {}),
                ...(search ? { q: search } : {}),
              })}`}
              className="inline-flex items-center rounded-lg border border-line bg-white px-3.5 py-2 text-[13px] transition-colors hover:border-ink"
            >
              Download CSV
            </a>
            <Link
              href="/admin/orders/import"
              className="inline-flex items-center rounded-lg border border-line bg-white px-3.5 py-2 text-[13px] transition-colors hover:border-ink"
            >
              {isSuper ? "Import" : "Imported history"}
            </Link>
          </div>
        }
      />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => pick(t.id)}
              className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] transition-colors ${
                status === t.id ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          placeholder="ES-20481, Ravi, 98765…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className={`${inputClass} sm:w-72`}
          aria-label="Search orders"
        />
      </div>

      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <Empty>No orders match.</Empty>
      ) : (
        <>
          {/* Table on wide screens */}
          <div className="hidden overflow-hidden rounded-xl border border-line bg-white/70 md:block">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-line bg-surface/40 text-[11px] uppercase tracking-[0.1em] text-muted">
                <tr>
                  <th className="px-4 py-3 font-normal">Order</th>
                  <th className="px-4 py-3 font-normal">Customer</th>
                  <th className="px-4 py-3 font-normal">Items</th>
                  <th className="px-4 py-3 font-normal">Status</th>
                  {isSuper && <th className="px-4 py-3 text-right font-normal">Total</th>}
                  <th className="px-4 py-3 text-right font-normal">Placed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((o) => (
                  <tr key={o.id} className="hover:bg-surface/40">
                    <td className="px-4 py-3">
                      <Link
                        href={`/admin/orders/${o.id}`}
                        className="font-mono text-[12px] underline-offset-2 hover:underline"
                      >
                        {o.number}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <p>{o.customer}</p>
                      <p className="text-[11px] text-muted">
                        {o.phone} · {o.city}
                      </p>
                    </td>
                    <td className="max-w-[240px] truncate px-4 py-3 text-muted" title={o.itemsLabel}>
                      {o.pieces} pc · {o.itemsLabel}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={o.status} />
                      {o.awb && <p className="mt-1 font-mono text-[10px] text-muted">{o.awb}</p>}
                    </td>
                    {isSuper && <td className="px-4 py-3 text-right">{rupees(o.totalPaise)}</td>}
                    <td className="px-4 py-3 text-right text-[12px] text-muted">{when(o.placedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards on phones */}
          <ul className="space-y-2 md:hidden">
            {data.items.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/admin/orders/${o.id}`}
                  className="block rounded-xl border border-line bg-white/70 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px]">{o.number}</span>
                    <StatusBadge status={o.status} />
                  </div>
                  <p className="mt-2 text-[13px]">
                    {o.customer} · {o.city}
                  </p>
                  <p className="mt-0.5 truncate text-[12px] text-muted">
                    {o.pieces} pc · {o.itemsLabel}
                  </p>
                  <div className="mt-2 flex justify-between text-[11px] text-muted">
                    <span>{when(o.placedAt)}</span>
                    {isSuper && <span className="text-[13px] text-ink">{rupees(o.totalPaise)}</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}
