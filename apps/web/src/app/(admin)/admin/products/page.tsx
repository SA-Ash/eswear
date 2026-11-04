"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Empty, Field, inputClass, Loading, Notice, PageHeader } from "@/components/admin/ui";
import { adminApi, rupees, useAdmin } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

export type PaletteColor = { id: string; name: string; hex: string };
type ProductRow = {
  id: string;
  slug: string;
  name: string;
  kind: "brief" | "accessory";
  inseam: number | null;
  active: boolean;
  mrpPaise: number;
  image: string | null;
  colors: string[];
  variantsOnSale: number;
  variants: number;
};

/** Admin + super admin: every product (on sale or hidden), and new ones. */
export default function Products() {
  const { data, error, loading } = useAdmin<{
    items: ProductRow[];
    palette: PaletteColor[];
    sizes: string[];
  }>("/products");
  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHeader
        title="Products"
        sub="Photos, details, MRP and what's on sale. Changes show on the shop within a minute."
        action={!adding && <Button onClick={() => setAdding(true)}>Add product</Button>}
      />
      {error && <Notice kind="error">{error}</Notice>}
      {adding && data && (
        <NewProduct palette={data.palette} sizes={data.sizes} onCancel={() => setAdding(false)} />
      )}
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <Empty>No products yet.</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.items.map((p) => (
            <li key={p.id}>
              <Link
                href={`/admin/products/${p.id}`}
                className="block overflow-hidden rounded-xl border border-line bg-white/70 transition-colors hover:border-ink"
              >
                <div className="aspect-[4/3] bg-surface">
                  {p.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.image} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-[12px] text-muted">
                      No photo yet
                    </div>
                  )}
                </div>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[15px]">{p.name}</p>
                    <span
                      className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] ${
                        p.active ? "bg-emerald-100 text-emerald-800" : "bg-zinc-100 text-zinc-600"
                      }`}
                    >
                      {p.active ? "On the shop" : "Hidden"}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-muted">
                    MRP {rupees(p.mrpPaise)} · {p.colors.join(", ") || "no colours on sale"} ·{" "}
                    {p.variantsOnSale}/{p.variants} options on sale
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-muted">/shop/{p.slug}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function NewProduct({
  palette,
  sizes,
  onCancel,
}: {
  palette: PaletteColor[];
  sizes: string[];
  onCancel: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    name: "",
    styleCode: "",
    inseam: 5,
    mrp: "1299",
    description: "",
    colors: ["black"] as string[],
    sizes: ["S", "M", "L", "XL"] as string[],
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await adminApi.post<{ id: string }>("/products", {
        name: form.name,
        styleCode: form.styleCode,
        inseam: form.inseam,
        mrpPaise: Math.round(Number(form.mrp) * 100),
        description: form.description,
        colors: form.colors,
        sizes: sizes.filter((s) => form.sizes.includes(s)),
      });
      router.push(`/admin/products/${r.data.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Card title="New product" className="mb-6">
      <form onSubmit={submit} className="space-y-4">
        {error && <Notice kind="error">{error}</Notice>}
        <div className="grid gap-4 sm:grid-cols-[1fr_140px_120px_140px]">
          <Field label="Name">
            <input
              required
              minLength={2}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={inputClass}
              placeholder="Shielded Sport Brief"
            />
          </Field>
          <Field label="Style code" hint="2–5 letters, starts every SKU">
            <input
              required
              pattern="[A-Za-z]{2,5}"
              value={form.styleCode}
              onChange={(e) => setForm({ ...form, styleCode: e.target.value.toUpperCase() })}
              className={`${inputClass} font-mono`}
              placeholder="SSP"
            />
          </Field>
          <Field label="Inseam">
            <select
              value={form.inseam}
              onChange={(e) => setForm({ ...form, inseam: Number(e.target.value) })}
              className={inputClass}
            >
              {[3, 5, 7].map((i) => (
                <option key={i} value={i}>
                  {i}&quot;
                </option>
              ))}
            </select>
          </Field>
          <Field label="MRP (₹, per piece)">
            <input
              required
              type="number"
              min={1}
              step="1"
              value={form.mrp}
              onChange={(e) => setForm({ ...form, mrp: e.target.value })}
              className={inputClass}
            />
          </Field>
        </div>
        <Field label="Description">
          <textarea
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className={inputClass}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="mb-2 text-[12px] font-medium">Colours</legend>
            <div className="flex flex-wrap gap-2">
              {palette.map((c) => (
                <label
                  key={c.id}
                  className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-[13px]"
                >
                  <input
                    type="checkbox"
                    checked={form.colors.includes(c.id)}
                    onChange={() => setForm({ ...form, colors: toggle(form.colors, c.id) })}
                  />
                  <span className="h-3 w-3 rounded-full border border-line" style={{ background: c.hex }} />
                  {c.name}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-[12px] font-medium">Sizes</legend>
            <div className="flex flex-wrap gap-2">
              {sizes.map((s) => (
                <label
                  key={s}
                  className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-[13px]"
                >
                  <input
                    type="checkbox"
                    checked={form.sizes.includes(s)}
                    onChange={() => setForm({ ...form, sizes: toggle(form.sizes, s) })}
                  />
                  {s}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <p className="text-[12px] text-muted">
          It starts <b>hidden</b> with 0 stock. Next: add photos, add stock under Inventory, then show it on
          the shop.
        </p>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || !form.colors.length || !form.sizes.length}>
            {busy ? "Creating…" : "Create product"}
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
