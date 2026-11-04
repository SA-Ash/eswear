"use client";

import { useState } from "react";
import { useMe } from "@/components/admin/AdminShell";
import SuperGate from "@/components/admin/SuperGate";
import { Button, Card, Field, inputClass, Loading, Notice, PageHeader } from "@/components/admin/ui";
import { adminApi, ROLE_LABEL, type StaffRole, useAdmin, when } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type StaffRow = {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

const ROLE_HELP: Record<StaffRole, string> = {
  sales:
    "Sales team: orders (update status), customer queries and customers. No catalog, stock, prices, money or staff.",
  admin:
    "Everything sales can, plus products (photos, details, MRP), stock and reviews. No amounts, payments, sale prices, coupons or staff.",
  super_admin: "Everything, including revenue, refunds, prices, coupons, staff and the audit log.",
};

type AccessRequest = {
  id: string;
  email: string;
  name: string;
  reason: string;
  status: "pending" | "approved" | "declined";
  role: StaffRole | null;
  decidedByEmail: string | null;
  decidedAt: string | null;
  createdAt: string;
};

/** People who asked to join from /admin/request-access. */
function AccessRequests({ onApproved }: { onApproved: (email: string, password: string) => void }) {
  const [tab, setTab] = useState<"pending" | "approved" | "declined">("pending");
  const { data, error, reload } = useAdmin<{ items: AccessRequest[] }>(`/staff/requests?status=${tab}`);
  const [roles, setRoles] = useState<Record<string, StaffRole>>({});
  const [msg, setMsg] = useState<string | null>(null);

  async function decide(r: AccessRequest, approve: boolean) {
    setMsg(null);
    try {
      if (approve) {
        const role = roles[r.id] ?? "admin";
        const res = await adminApi.post<{ temporaryPassword: string }>(`/staff/requests/${r.id}/approve`, {
          role,
        });
        onApproved(r.email, res.data.temporaryPassword);
      } else {
        if (!window.confirm(`Decline ${r.email}'s request?`)) return;
        await adminApi.post(`/staff/requests/${r.id}/decline`);
      }
      reload();
    } catch (e) {
      setMsg(errorMessage(e));
    }
  }

  const items = data?.items ?? [];
  return (
    <Card title="Access requests" className="mb-6">
      <div className="mb-4 flex gap-1">
        {(["pending", "approved", "declined"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-full px-3 py-1 text-[12px] capitalize ${
              tab === t ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"
            }`}
          >
            {t === "pending" ? "Waiting" : t}
          </button>
        ))}
      </div>
      {(error || msg) && (
        <div className="mb-3">
          <Notice kind="error">{error ?? msg}</Notice>
        </div>
      )}
      {!items.length ? (
        <p className="text-[13px] text-muted">
          {tab === "pending"
            ? "No one is waiting. New team members can ask from the sign-in page (Request access)."
            : `No ${tab} requests.`}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((r) => (
            <li key={r.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="text-[14px]">
                  {r.name} <span className="text-[12px] text-muted">· {r.email}</span>
                </p>
                {r.reason && <p className="mt-0.5 text-[12px] text-ink/80">“{r.reason}”</p>}
                <p className="mt-0.5 text-[11px] text-muted">
                  Asked {when(r.createdAt)}
                  {r.decidedByEmail &&
                    ` · ${r.status} by ${r.decidedByEmail} ${when(r.decidedAt)}${r.role ? ` as ${ROLE_LABEL[r.role]}` : ""}`}
                </p>
              </div>
              {r.status === "pending" && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Role for ${r.email}`}
                    value={roles[r.id] ?? "admin"}
                    onChange={(e) => setRoles({ ...roles, [r.id]: e.target.value as StaffRole })}
                    className={`${inputClass} w-auto`}
                  >
                    <option value="sales">Sales</option>
                    <option value="admin">Admin</option>
                    <option value="super_admin">Super admin</option>
                  </select>
                  <Button onClick={() => void decide(r, true)}>Approve</Button>
                  <Button variant="danger" onClick={() => void decide(r, false)}>
                    Decline
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function StaffView() {
  const me = useMe();
  const { data, error, loading, reload } = useAdmin<{ items: StaffRow[] }>("/staff");
  const [form, setForm] = useState({ email: "", name: "", role: "admin" as StaffRole });
  // A temporary password, shown once. Signing in with it emails them a link to set their own.
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setMsg(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setMsg(errorMessage(e));
    }
  }

  return (
    <>
      <PageHeader title="Staff" sub="Who can sign in to this portal, and what they can do." />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {(Object.keys(ROLE_HELP) as StaffRole[]).map((r) => (
          <div
            key={r}
            className={`rounded-xl p-4 ${r === "super_admin" ? "bg-ink text-white" : "border border-line bg-white/70"}`}
          >
            <p className="text-[13px] font-medium">{ROLE_LABEL[r]}</p>
            <p className={`mt-1 text-[12px] ${r === "super_admin" ? "text-white/70" : "text-muted"}`}>
              {ROLE_HELP[r]}
            </p>
          </div>
        ))}
      </div>

      {secret && (
        <div className="mb-6 rounded-xl border-2 border-accent bg-accent/5 p-4">
          <p className="text-[13px]">
            Temporary password for <b>{secret.email}</b>. Shown once: copy it now and give it to them
            privately.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded bg-white px-3 py-1.5 font-mono text-[15px]">{secret.password}</code>
            <Button variant="ghost" onClick={() => void navigator.clipboard?.writeText(secret.password)}>
              Copy
            </Button>
            <Button variant="ghost" onClick={() => setSecret(null)}>
              Done
            </Button>
          </div>
          <p className="mt-2 text-[11px] text-muted">
            When they sign in with it, we email them a link to verify their email and set their own password;
            this one stops working then.
          </p>
        </div>
      )}
      {(error || msg) && (
        <div className="mb-4">
          <Notice kind="error">{error ?? msg}</Notice>
        </div>
      )}

      <AccessRequests
        onApproved={(email, password) => {
          setSecret({ email, password });
          reload();
        }}
      />

      <Card title="Add someone">
        <form
          className="grid gap-4 sm:grid-cols-[1fr_1fr_160px_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await adminApi.post<{ temporaryPassword: string }>("/staff", form);
              setSecret({ email: form.email, password: r.data.temporaryPassword });
              setForm({ email: "", name: "", role: "admin" });
            });
          }}
        >
          <Field label="Name">
            <input
              required
              minLength={2}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Work email">
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Role">
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as StaffRole })}
              className={inputClass}
            >
              <option value="sales">Sales</option>
              <option value="admin">Admin</option>
              <option value="super_admin">Super admin</option>
            </select>
          </Field>
          <Button type="submit">Add</Button>
        </form>
      </Card>

      <div className="mt-6">
        {loading && !data ? (
          <Loading />
        ) : (
          <ul className="space-y-2">
            {data?.items.map((s) => {
              const self = s.id === me.id;
              return (
                <li
                  key={s.id}
                  className={`rounded-xl border border-line bg-white/70 p-4 ${s.active ? "" : "opacity-60"}`}
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px]">
                        {s.name} {self && <span className="text-[11px] text-muted">(you)</span>}
                      </p>
                      <p className="truncate text-[12px] text-muted">{s.email}</p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] ${s.role === "super_admin" ? "bg-accent text-white" : "bg-surface"}`}
                    >
                      {ROLE_LABEL[s.role]}
                    </span>
                    <span className="w-36 text-[11px] text-muted">
                      {s.active ? `Last in ${when(s.lastLoginAt)}` : "Deactivated"}
                    </span>
                  </div>
                  {!self && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                      <select
                        aria-label={`Role for ${s.email}`}
                        value={s.role}
                        onChange={(e) =>
                          void run(() =>
                            adminApi.patch(`/staff/${s.id}`, { role: e.target.value as StaffRole }),
                          )
                        }
                        className={`${inputClass} w-auto py-1.5`}
                      >
                        <option value="sales">Sales</option>
                        <option value="admin">Admin</option>
                        <option value="super_admin">Super admin</option>
                      </select>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          if (
                            !window.confirm(
                              `Reset ${s.email}'s password? Their current password and sessions stop working now; you get a temporary one to give them.`,
                            )
                          )
                            return;
                          void run(async () => {
                            const r = await adminApi.post<{ temporaryPassword: string }>(
                              `/staff/${s.id}/reset-password`,
                            );
                            setSecret({ email: s.email, password: r.data.temporaryPassword });
                          });
                        }}
                      >
                        Reset password
                      </Button>
                      <Button
                        variant={s.active ? "danger" : "ghost"}
                        onClick={() =>
                          void run(() => adminApi.patch(`/staff/${s.id}`, { active: !s.active }))
                        }
                      >
                        {s.active ? "Deactivate" : "Reactivate"}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

export default function AdminStaff() {
  return (
    <SuperGate title="Staff">
      <StaffView />
    </SuperGate>
  );
}
