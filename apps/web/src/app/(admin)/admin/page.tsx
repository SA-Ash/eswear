"use client";

import Link from "next/link";
import { useMe } from "@/components/admin/AdminShell";
import { RevenueChart } from "@/components/admin/RevenueChart";
import {
  Card,
  Empty,
  Loading,
  Notice,
  PageHeader,
  Stat,
  StatusBadge,
  SuperOnlyNote,
} from "@/components/admin/ui";
import { type OrderRow, rupees, useAdmin, when } from "@/lib/admin/api";

type Dashboard = {
  ordersToday: number;
  toShip: number;
  inTransit: number;
  outOfStock: number;
  lowStock: number;
  reviews7d: number;
  customers7d: number;
  recentOrders: OrderRow[];
  money?: {
    todayPaise: number;
    last7Paise: number;
    last30Paise: number;
    orders30: number;
    avgOrderPaise: number;
    refunded30Paise: number;
    series: { date: string; revenuePaise: number; orders: number }[];
  };
};

export default function AdminDashboard() {
  const me = useMe();
  const { data, error, loading } = useAdmin<Dashboard>("/dashboard");
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHeader title={`${greeting}, ${me.name.split(" ")[0]}`} sub="Here's what needs attention today." />
      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data ? (
        <Loading />
      ) : data ? (
        <div className="space-y-6">
          {data.money && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat tone="money" label="Revenue today" value={rupees(data.money.todayPaise)} />
              <Stat tone="money" label="Last 7 days" value={rupees(data.money.last7Paise)} />
              <Stat
                tone="money"
                label="Last 30 days"
                value={rupees(data.money.last30Paise)}
                hint={`${data.money.orders30} orders`}
              />
              <Stat
                tone="money"
                label="Avg order (30 d)"
                value={rupees(data.money.avgOrderPaise)}
                hint={`Refunded ${rupees(data.money.refunded30Paise)}`}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Orders today" value={data.ordersToday} href="/admin/orders" />
            <Stat
              label="To pack & ship"
              value={data.toShip}
              tone={data.toShip ? "warn" : "default"}
              href="/admin/orders?status=to_ship"
            />
            <Stat label="With the courier" value={data.inTransit} href="/admin/orders?status=in_transit" />
            <Stat
              label="Stock alerts"
              value={data.outOfStock + data.lowStock}
              hint={`${data.outOfStock} out · ${data.lowStock} low`}
              tone={data.outOfStock ? "warn" : "default"}
              href="/admin/inventory"
            />
            <Stat label="New customers (7 d)" value={data.customers7d} href="/admin/customers" />
            <Stat label="New reviews (7 d)" value={data.reviews7d} href="/admin/reviews" />
          </div>

          {data.money && (
            <Card title="Revenue, last 30 days (net of refunds)">
              <RevenueChart series={data.money.series} />
            </Card>
          )}

          <Card title="Latest orders">
            {!data.recentOrders.length ? (
              <Empty>No orders yet.</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {data.recentOrders.map((o) => (
                  <li key={o.id}>
                    <Link
                      href={`/admin/orders/${o.id}`}
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 hover:bg-surface/40"
                    >
                      <span className="font-mono text-[12px]">{o.number}</span>
                      <span className="min-w-0 flex-1 truncate text-[13px]">
                        {o.customer} · {o.city}
                      </span>
                      <StatusBadge status={o.status} />
                      {o.totalPaise !== undefined && (
                        <span className="w-20 text-right text-[13px]">{rupees(o.totalPaise)}</span>
                      )}
                      <span className="hidden w-28 text-right text-[11px] text-muted sm:block">
                        {when(o.placedAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {!data.money && (
              <div className="mt-4">
                <SuperOnlyNote />
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </>
  );
}
