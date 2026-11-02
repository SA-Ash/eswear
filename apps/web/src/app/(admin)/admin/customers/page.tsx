"use client";

import { useEffect, useState } from "react";
import { useMe } from "@/components/admin/AdminShell";
import { Empty, inputClass, Loading, Notice, PageHeader, Pager } from "@/components/admin/ui";
import { type Page, rupees, useAdmin, when } from "@/lib/admin/api";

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
  const { data, error, loading } = useAdmin<Page<Customer>>(`/customers?${qs}`);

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
              <div key={c.id} className="rounded-xl border border-line bg-white/70 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-[12px] text-white">
                      {c.name
                        .split(" ")
                        .map((w) => w[0])
                        .join("")
                        .slice(0, 2)
                        .toUpperCase() || "?"}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[14px]">{c.name}</p>
                      <p className="truncate text-[12px] text-muted">{c.phone ?? c.email ?? "—"}</p>
                    </div>
                  </div>
                  <span className="rounded-full bg-surface px-2 py-0.5 text-[11px]">
                    {c.orders} {c.orders === 1 ? "order" : "orders"}
                  </span>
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
    </>
  );
}
