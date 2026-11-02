"use client";

import { useState } from "react";
import { RevenueChart } from "@/components/admin/RevenueChart";
import SuperGate from "@/components/admin/SuperGate";
import { Card, Loading, Notice, PageHeader, Stat } from "@/components/admin/ui";
import { rupees, useAdmin } from "@/lib/admin/api";

type Finance = {
  todayPaise: number;
  last7Paise: number;
  last30Paise: number;
  orders30: number;
  avgOrderPaise: number;
  refunded30Paise: number;
  series: { date: string; revenuePaise: number; orders: number }[];
};

function FinanceView() {
  const [days, setDays] = useState(30);
  const { data, error, loading } = useAdmin<Finance>(`/finance?days=${days}`);
  return (
    <>
      <PageHeader
        title="Finance"
        sub="Revenue from paid orders, net of refunds (IST days)."
        action={
          <div className="flex gap-1">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-full px-3.5 py-1.5 text-[12px] ${days === d ? "bg-ink text-white" : "border border-line bg-white"}`}
              >
                {d} days
              </button>
            ))}
          </div>
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data ? (
        <Loading />
      ) : data ? (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat tone="money" label="Today" value={rupees(data.todayPaise)} />
            <Stat tone="money" label="Last 7 days" value={rupees(data.last7Paise)} />
            <Stat
              tone="money"
              label={`Last ${days} days`}
              value={rupees(data.last30Paise)}
              hint={`${data.orders30} orders`}
            />
            <Stat
              tone="money"
              label="Average order"
              value={rupees(data.avgOrderPaise)}
              hint={`Refunded ${rupees(data.refunded30Paise)}`}
            />
          </div>
          <Card title={`Revenue per day, last ${days} days`}>
            <RevenueChart series={data.series} />
          </Card>
          <Card title="Days">
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-bg text-left text-[11px] uppercase tracking-[0.1em] text-muted">
                  <tr>
                    <th className="py-2 font-normal">Date</th>
                    <th className="py-2 text-right font-normal">Orders</th>
                    <th className="py-2 text-right font-normal">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {[...data.series].reverse().map((d) => (
                    <tr key={d.date}>
                      <td className="py-2">{d.date}</td>
                      <td className="py-2 text-right">{d.orders}</td>
                      <td className="py-2 text-right">{rupees(d.revenuePaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <p className="text-[12px] text-muted">
            Payouts, fees and settlements are in the Razorpay dashboard. Refund an order from its page.
          </p>
        </div>
      ) : null}
    </>
  );
}

export default function AdminFinance() {
  return (
    <SuperGate title="Finance">
      <FinanceView />
    </SuperGate>
  );
}
