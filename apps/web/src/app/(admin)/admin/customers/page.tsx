"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useMe } from "@/components/admin/AdminShell";
import {
  Button,
  Empty,
  inputClass,
  Loading,
  Notice,
  PageHeader,
  Pager,
  StatusBadge,
} from "@/components/admin/ui";
import { adminApi, type Page, rupees, useAdmin, when } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type Customer = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  joinedAt: string;
  orders: number;
  lastOrderAt: string | null;
  spentPaise?: number;
};

type CustomerDetail = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  joinedAt: string;
  orders: number;
  recentOrders: {
    id: string;
    number: string;
    status: string;
    placedAt: string | null;
    pieces: number;
    itemsLabel: string;
    totalPaise?: number;
  }[];
};

const initials = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "?";

export default function AdminCustomers() {
  const isSuper = useMe().role === "super_admin";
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
  const qs = new URLSearchParams({ page: String(page), ...(search ? { q: search } : {}) });
  const { data, error, loading, reload } = useAdmin<Page<Customer>>(`/customers?${qs}`);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <>
      <PageHeader
        title="Customers"
        sub={data ? `${data.total} accounts` : undefined}
        action={
          <input
            type="search"
            placeholder="Name, phone or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className={`${inputClass} sm:w-72`}
            aria-label="Search customers"
          />
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <Empty>No customers match.</Empty>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {data.items.map((c) => (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => setOpen(c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setOpen(c.id);
                  }
                }}
                className="cursor-pointer rounded-xl border border-line bg-white/70 p-4 text-left transition-colors hover:border-ink focus-visible:border-ink focus-visible:outline-none"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-[12px] text-white">
                      {initials(c.name)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[14px]">{c.name}</p>
                      <p className="truncate text-[12px] text-muted">{c.phone ?? c.email ?? "—"}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded-full bg-surface px-2 py-0.5 text-[11px]">
                      {c.orders} {c.orders === 1 ? "order" : "orders"}
                    </span>
                    {isSuper && (
                      <button
                        type="button"
                        aria-label={`Remove ${c.name}`}
                        title="Remove customer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(c.id);
                        }}
                        className="flex h-6 w-6 items-center justify-center rounded-full text-[15px] leading-none text-muted transition-colors hover:bg-accent hover:text-white"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex justify-between border-t border-line pt-3 text-[11px] text-muted">
                  <span>Joined {when(c.joinedAt, false)}</span>
                  {isSuper ? (
                    <span className="text-[12px] text-ink">{rupees(c.spentPaise)} spent</span>
                  ) : (
                    <span>Last order {when(c.lastOrderAt, false)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
      {open && (
        <CustomerDialog
          id={open}
          canDelete={isSuper}
          onClose={() => setOpen(null)}
          onDeleted={() => {
            setOpen(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function CustomerDialog({
  id,
  canDelete,
  onClose,
  onDeleted,
}: {
  id: string;
  canDelete: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { data: c, error } = useAdmin<CustomerDetail>(`/customers/${id}`);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function remove() {
    setBusy(true);
    setDeleteError("");
    try {
      await adminApi.delete(`/customers/${id}`);
      onDeleted();
    } catch (err) {
      setDeleteError(errorMessage(err));
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Customer details"
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/30 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-bg p-6 sm:rounded-2xl">
        {error ? (
          <Notice kind="error">{error}</Notice>
        ) : !c ? (
          <Loading />
        ) : (
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] text-white">
                {initials(c.name)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[16px]">{c.name}</p>
                <p className="text-[12px] text-muted">
                  Joined {when(c.joinedAt, false)} · {c.orders} {c.orders === 1 ? "order" : "orders"}
                </p>
              </div>
            </div>

            <section>
              <h2 className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
                Personal details
              </h2>
              <dl className="divide-y divide-line rounded-xl border border-line bg-white/70 text-[13px]">
                {(
                  [
                    ["Name", c.name],
                    ["Phone", c.phone ?? "—"],
                    ["Email", c.email ?? "—"],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
                    <dt className="text-muted">{k}</dt>
                    <dd className="truncate">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section>
              <h2 className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
                Recent orders
              </h2>
              {!c.recentOrders.length ? (
                <Empty>No orders yet.</Empty>
              ) : (
                <ul className="divide-y divide-line rounded-xl border border-line bg-white/70">
                  {c.recentOrders.map((o) => (
                    <li key={o.id}>
                      <Link
                        href={`/admin/orders/${o.id}`}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-surface/60"
                      >
                        <div className="min-w-0">
                          <p className="text-[13px]">
                            {o.number} <span className="text-muted">· {when(o.placedAt, false)}</span>
                          </p>
                          <p className="truncate text-[11px] text-muted">{o.itemsLabel}</p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <StatusBadge status={o.status} />
                          {o.totalPaise != null && (
                            <span className="text-[12px]">{rupees(o.totalPaise)}</span>
                          )}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {deleteError && <Notice kind="error">{deleteError}</Notice>}
            {confirming && (
              <Notice kind="error">
                Delete {c.name === "—" ? "this customer" : c.name}? Their personal details are erased and they
                are signed out. Orders stay for tax records. This can&apos;t be undone.
              </Notice>
            )}

            <div className="flex justify-end gap-2">
              {canDelete &&
                (confirming ? (
                  <>
                    <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
                      Keep
                    </Button>
                    <Button variant="danger" onClick={remove} disabled={busy}>
                      {busy ? "Deleting…" : "Yes, delete"}
                    </Button>
                  </>
                ) : (
                  <Button variant="danger" onClick={() => setConfirming(true)}>
                    Delete
                  </Button>
                ))}
              {!confirming && <Button onClick={onClose}>OK</Button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
