"use client";

import { useState } from "react";
import SuperGate from "@/components/admin/SuperGate";
import { Empty, Loading, Notice, PageHeader, Pager } from "@/components/admin/ui";
import { type Page, useAdmin, when } from "@/lib/admin/api";

type Entry = {
  id: string;
  staffEmail: string;
  action: string;
  target: string;
  detail: Record<string, unknown>;
  at: string;
};

const ACTION_LABEL: Record<string, string> = {
  "auth.login": "Signed in",
  "auth.password_changed": "Changed their password",
  "order.retry_shipment": "Retried shipment booking",
  "order.refund": "Refunded",
  "inventory.adjust": "Adjusted stock",
  "inventory.restock_eta": "Set restock date",
  "review.show": "Showed review",
  "review.hide": "Hid review",
  "review.delete": "Deleted review",
  "pricing.sale": "Changed the launch sale",
  "pricing.coupon_create": "Created coupon",
  "pricing.coupon_on": "Turned coupon on",
  "pricing.coupon_off": "Turned coupon off",
  "staff.create": "Added staff",
  "staff.update": "Changed staff",
  "staff.reset_password": "Reset a password",
  "staff.request_approved": "Approved an access request",
  "staff.request_declined": "Declined an access request",
};

function AuditView() {
  const [page, setPage] = useState(1);
  const { data, error, loading } = useAdmin<Page<Entry>>(`/audit?page=${page}&pageSize=50`);
  return (
    <>
      <PageHeader title="Audit log" sub="Every change made in this portal, newest first." />
      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <Empty>Nothing yet.</Empty>
      ) : (
        <>
          <ol className="divide-y divide-line rounded-xl border border-line bg-white/70">
            {data.items.map((e) => {
              const detail = Object.entries(e.detail ?? {})
                .filter(([, v]) => v !== undefined && v !== null && v !== "")
                .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
                .join(" · ");
              return (
                <li key={e.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
                  <span className="w-36 shrink-0 text-[11px] text-muted">{when(e.at)}</span>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p>
                      <span className="text-muted">{e.staffEmail}</span> ·{" "}
                      {ACTION_LABEL[e.action] ?? e.action}
                      {e.target && <span className="font-mono text-[12px]"> {e.target}</span>}
                    </p>
                    {detail && <p className="mt-0.5 break-words text-[11px] text-muted">{detail}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}

export default function AdminAudit() {
  return (
    <SuperGate title="Audit log">
      <AuditView />
    </SuperGate>
  );
}
