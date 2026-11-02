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
  admin: "Orders, customers, stock and reviews. No amounts, payments, prices or staff.",
  super_admin: "Everything, including revenue, refunds, prices, coupons, staff and the audit log.",
};

function StaffView() {
  const me = useMe();
  const { data, error, loading, reload } = useAdmin<{ items: StaffRow[] }>("/staff");
  const [form, setForm] = useState({ email: "", name: "", role: "admin" as StaffRole });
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
      <div className="mb-6 grid gap-3 sm:grid-cols-2">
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
            Temporary password for <b>{secret.email}</b>. Shown once: copy it now and send it privately.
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
          <p className="mt-2 text-[11px] text-muted">They should change it under Account after signing in.</p>
        </div>
      )}
      {(error || msg) && (
        <div className="mb-4">
          <Notice kind="error">{error ?? msg}</Notice>
        </div>
      )}

      <Card title="Add someone">
        <form
          className="grid gap-4 sm:grid-cols-[1fr_1fr_160px_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await adminApi.post<{ password: string }>("/staff", form);
              setSecret({ email: form.email, password: r.data.password });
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
                      <Button
                        variant="ghost"
                        onClick={() =>
                          void run(() =>
                            adminApi.patch(`/staff/${s.id}`, {
                              role: s.role === "admin" ? "super_admin" : "admin",
                            }),
                          )
                        }
                      >
                        Make {s.role === "admin" ? "super admin" : "admin"}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          if (!window.confirm(`Reset ${s.email}'s password? Their sessions end now.`)) return;
                          void run(async () => {
                            const r = await adminApi.post<{ password: string }>(
                              `/staff/${s.id}/reset-password`,
                            );
                            setSecret({ email: s.email, password: r.data.password });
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
