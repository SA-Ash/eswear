"use client";

import { useState } from "react";
import { Button, Field, inputClass, Loading, Notice, PageHeader } from "@/components/admin/ui";
import { adminApi, useAdmin, when } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type Row = {
  sku: string;
  label: string;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  restockEta: string | null;
};

function level(r: Row) {
  if (r.available <= 0) return { text: "Out of stock", cls: "bg-accent/15 text-accent" };
  if (r.available <= r.lowStockThreshold) return { text: "Low", cls: "bg-amber-100 text-amber-800" };
  return { text: "In stock", cls: "bg-emerald-100 text-emerald-800" };
}

export default function AdminInventory() {
  const { data, error, loading, reload } = useAdmin<{ items: Row[] }>("/inventory");
  const [editing, setEditing] = useState<Row | null>(null);
  const [filter, setFilter] = useState<"all" | "attention">("all");
  const rows = (data?.items ?? []).filter((r) => filter === "all" || r.available <= r.lowStockThreshold);

  return (
    <>
      <PageHeader
        title="Inventory"
        sub="Available = on hand − held in open checkouts."
        action={
          <div className="flex gap-1">
            {(["all", "attention"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-full px-3.5 py-1.5 text-[12px] ${filter === f ? "bg-ink text-white" : "border border-line bg-white"}`}
              >
                {f === "all" ? "All SKUs" : "Needs attention"}
              </button>
            ))}
          </div>
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data ? (
        <Loading />
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => {
            const l = level(r);
            return (
              <button
                key={r.sku}
                type="button"
                onClick={() => setEditing(r)}
                className="rounded-xl border border-line bg-white/70 p-4 text-left transition-colors hover:border-ink"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[13px] leading-snug">{r.label}</p>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${l.cls}`}>
                    {l.text}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[10px] text-muted">{r.sku}</p>
                <div className="mt-3 flex items-end justify-between">
                  <p className="font-serif text-3xl leading-none">{r.available}</p>
                  <p className="text-right text-[11px] text-muted">
                    {r.onHand} on hand · {r.reserved} held
                    {r.restockEta && (
                      <>
                        <br />
                        Restock {when(r.restockEta, false)}
                      </>
                    )}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {editing && (
        <StockDialog
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function StockDialog({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const [delta, setDelta] = useState("");
  const [note, setNote] = useState("");
  const [eta, setEta] = useState(row.restockEta?.slice(0, 10) ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(delta);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (delta && n !== 0) await adminApi.post(`/inventory/${row.sku}/adjust`, { delta: n, note });
      const before = row.restockEta?.slice(0, 10) ?? "";
      if (eta !== before) await adminApi.put(`/inventory/${row.sku}/restock-eta`, { eta: eta || null });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
    >
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <form
        onSubmit={save}
        className="relative w-full max-w-md space-y-4 rounded-t-2xl bg-bg p-6 sm:rounded-2xl"
      >
        <div>
          <p className="text-[15px]">{row.label}</p>
          <p className="font-mono text-[11px] text-muted">
            {row.sku} · {row.available} available
          </p>
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <Field
          label="Change stock by"
          hint="Positive to add (new delivery), negative to remove (damaged, lost)."
        >
          <div className="flex gap-2">
            {[-1, 10, 50, 100].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setDelta(String(v))}
                className="rounded-lg border border-line bg-white px-2.5 py-1 text-[12px] hover:border-ink"
              >
                {v > 0 ? `+${v}` : v}
              </button>
            ))}
          </div>
          <input
            type="number"
            step={1}
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            className={`${inputClass} mt-2`}
            placeholder="e.g. 50 or -2"
          />
        </Field>
        {delta && n !== 0 && (
          <Field label="Reason">
            <input
              required
              minLength={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={inputClass}
              placeholder="New batch from the factory"
            />
          </Field>
        )}
        <Field label="Restock date (shown when sold out)">
          <input type="date" value={eta} onChange={(e) => setEta(e.target.value)} className={inputClass} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </div>
  );
}
