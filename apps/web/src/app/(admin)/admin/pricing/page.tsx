"use client";

import { useState } from "react";
import SuperGate from "@/components/admin/SuperGate";
import {
  Button,
  Card,
  Empty,
  Field,
  inputClass,
  Loading,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/admin/ui";
import { adminApi, rupees, useAdmin, when } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type Sale = {
  percentOff: number;
  amountOffPaise: number | null;
  startsAt: string;
  endsAt: string;
  active: boolean;
};
type Coupon = {
  id: string;
  code: string;
  type: "percent" | "flat";
  value: number;
  minOrderPaise: number | null;
  firstOrderOnly: boolean;
  perUserLimit: number;
  usageLimit: number | null;
  usedCount: number;
  requiresGrant: boolean;
  endsAt: string | null;
  active: boolean;
  label: string | null;
};

function SaleCard() {
  const { data, error, loading, reload } = useAdmin<Sale | null>("/pricing/sale");
  if (loading && data === undefined) return <Loading />;
  if (error) return <Notice kind="error">{error}</Notice>;
  if (!data) return <Empty>No launch sale set up (run the seed).</Empty>;
  // Re-mounts with fresh values after each save.
  return <SaleForm key={JSON.stringify(data)} sale={data} onSaved={reload} />;
}

function SaleForm({ sale: data, onSaved }: { sale: Sale; onSaved: () => void }) {
  const [form, setForm] = useState({
    amount: data.amountOffPaise ? String(data.amountOffPaise / 100) : "",
    percent: String(data.percentOff),
    endsAt: data.endsAt.slice(0, 10),
    active: data.active,
  });
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await adminApi.patch("/pricing/sale", {
        percentOff: Number(form.percent),
        amountOffPaise: form.amount ? Math.round(Number(form.amount) * 100) : null,
        endsAt: form.endsAt,
        active: form.active,
      });
      setMsg({ kind: "ok", text: "Saved. Shop prices update within a minute." });
      onSaved();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    }
  }

  return (
    <Card title="Launch sale">
      <form onSubmit={save} className="space-y-4">
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Off per brief (₹)" hint="Fixed amount off the MRP. Empty = use the % instead.">
            <input
              type="number"
              min={0}
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Badge %" hint='Shown as "31% OFF".'>
            <input
              type="number"
              min={0}
              max={90}
              required
              value={form.percent}
              onChange={(e) => setForm({ ...form, percent: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Ends on">
            <input
              type="date"
              required
              value={form.endsAt}
              onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
              className={inputClass}
            />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={form.active}
            onChange={(e) => setForm({ ...form, active: e.target.checked })}
          />
          Sale is on
        </label>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-muted">Started {when(data.startsAt, false)}</p>
          <Button type="submit">Save sale</Button>
        </div>
      </form>
    </Card>
  );
}

function Coupons() {
  const { data, error, loading, reload } = useAdmin<{ items: Coupon[] }>("/pricing/coupons");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    code: "",
    type: "percent",
    value: "",
    min: "",
    firstOrderOnly: false,
    usageLimit: "",
    endsAt: "",
    label: "",
  });
  const [msg, setMsg] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await adminApi.post("/pricing/coupons", {
        code: form.code,
        type: form.type,
        value: form.type === "percent" ? Number(form.value) : Math.round(Number(form.value) * 100),
        ...(form.min ? { minOrderPaise: Math.round(Number(form.min) * 100) } : {}),
        firstOrderOnly: form.firstOrderOnly,
        perUserLimit: 1,
        ...(form.usageLimit ? { usageLimit: Number(form.usageLimit) } : {}),
        ...(form.endsAt ? { endsAt: form.endsAt } : {}),
        ...(form.label ? { label: form.label } : {}),
      });
      setOpen(false);
      setForm({
        code: "",
        type: "percent",
        value: "",
        min: "",
        firstOrderOnly: false,
        usageLimit: "",
        endsAt: "",
        label: "",
      });
      reload();
    } catch (err) {
      setMsg(errorMessage(err));
    }
  }

  return (
    <Card title="Coupons">
      {error && <Notice kind="error">{error}</Notice>}
      <div className="mb-4 flex justify-end">
        <Button variant={open ? "ghost" : "primary"} onClick={() => setOpen(!open)}>
          {open ? "Cancel" : "New coupon"}
        </Button>
      </div>
      {open && (
        <form onSubmit={create} className="mb-6 space-y-4 rounded-xl bg-surface/50 p-4">
          {msg && <Notice kind="error">{msg}</Notice>}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Code">
              <input
                required
                pattern="[A-Za-z0-9]{3,20}"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                className={inputClass}
                placeholder="DIWALI15"
              />
            </Field>
            <Field label="Type">
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value })}
                className={inputClass}
              >
                <option value="percent">% off</option>
                <option value="flat">₹ off</option>
              </select>
            </Field>
            <Field label={form.type === "percent" ? "Percent" : "Rupees"}>
              <input
                type="number"
                min={1}
                max={form.type === "percent" ? 90 : undefined}
                required
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Min order (₹, optional)">
              <input
                type="number"
                min={0}
                value={form.min}
                onChange={(e) => setForm({ ...form, min: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Total uses (optional)">
              <input
                type="number"
                min={1}
                value={form.usageLimit}
                onChange={(e) => setForm({ ...form, usageLimit: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Ends on (optional)">
              <input
                type="date"
                value={form.endsAt}
                onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Label shown at checkout (optional)">
            <input
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              className={inputClass}
              placeholder="15% off for Diwali"
            />
          </Field>
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={form.firstOrderOnly}
              onChange={(e) => setForm({ ...form, firstOrderOnly: e.target.checked })}
            />
            First order only
          </label>
          <Button type="submit">Create coupon</Button>
        </form>
      )}
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <Empty>No coupons yet.</Empty>
      ) : (
        <ul className="divide-y divide-line">
          {data.items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <span className="font-mono text-[13px]">{c.code}</span>
              <span className="text-[13px]">
                {c.type === "percent" ? `${c.value}% off` : `${rupees(c.value)} off`}
              </span>
              <span className="min-w-0 flex-1 text-[11px] text-muted">
                {[
                  c.minOrderPaise ? `min ${rupees(c.minOrderPaise)}` : null,
                  c.firstOrderOnly ? "first order" : null,
                  c.requiresGrant ? "granted only" : null,
                  `${c.usedCount}${c.usageLimit ? `/${c.usageLimit}` : ""} used`,
                  c.endsAt ? `ends ${when(c.endsAt, false)}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <StatusBadge status={c.active ? "approved" : "rejected"} label={c.active ? "Active" : "Off"} />
              <Button
                variant="ghost"
                onClick={() =>
                  void adminApi.patch(`/pricing/coupons/${c.id}`, { active: !c.active }).then(reload)
                }
              >
                {c.active ? "Turn off" : "Turn on"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function AdminPricing() {
  return (
    <SuperGate title="Pricing & coupons">
      <PageHeader
        title="Pricing & coupons"
        sub="Changes apply to the live shop. Every change is in the audit log."
      />
      <div className="space-y-6">
        <SaleCard />
        <Coupons />
      </div>
    </SuperGate>
  );
}
