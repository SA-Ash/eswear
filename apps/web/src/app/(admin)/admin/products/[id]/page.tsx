"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useMe } from "@/components/admin/AdminShell";
import { Button, Card, Field, inputClass, Loading, Notice, PageHeader } from "@/components/admin/ui";
import { adminApi, rupees, useAdmin } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";
import type { PaletteColor } from "../page";

type Image = { key: string; url: string; alt: string; color: string | null };
type Variant = { sku: string; color: string; size: string; active: boolean; available: number };
type Product = {
  id: string;
  slug: string;
  name: string;
  kind: "brief" | "accessory";
  inseam: number | null;
  inSale: boolean;
  description: string;
  accordions: { title: string; body: string }[];
  mrpPaise: number;
  hsn: string;
  popularity: number;
  keywords: string;
  sellsInPacks: boolean;
  active: boolean;
  images: Image[];
  variants: Variant[];
  palette: PaletteColor[];
  sizes: string[];
};

/** Edit one product: details & MRP, photos, colours / sizes on sale, show or hide. */
export default function ProductEditor() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = useAdmin<Product>(`/products/${id}`);
  const isSuper = useMe().role === "super_admin";
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "ok", text: ok });
      reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading />;
  if (error || !data) return <Notice kind="error">{error ?? "Product not found"}</Notice>;
  const p = data;

  return (
    <>
      <Link href="/admin/products" className="text-[12px] text-muted hover:text-ink">
        ← All products
      </Link>
      <PageHeader
        title={p.name}
        sub={`/shop/${p.slug} · ${p.kind}${p.inseam ? ` · ${p.inseam}" inseam` : ""} · MRP ${rupees(p.mrpPaise)} · ${
          p.inSale ? "in the launch sale" : "not in the sale"
        }`}
        action={
          <div className="flex flex-wrap gap-2">
            {isSuper && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void act(
                    () => adminApi.put(`/products/${p.id}/sale`, { inSale: !p.inSale }),
                    p.inSale ? "Taken out of the launch sale." : "In the launch sale now.",
                  )
                }
              >
                {p.inSale ? "Remove from sale" : "Add to launch sale"}
              </Button>
            )}
            {p.active && (
              <a
                href={`/shop/${p.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center rounded-lg border border-line bg-white px-3.5 py-2 text-[13px] hover:border-ink"
              >
                View on shop
              </a>
            )}
            <Button
              variant={p.active ? "danger" : "primary"}
              disabled={busy}
              onClick={() => {
                if (p.active && !window.confirm(`Hide ${p.name} from the shop?`)) return;
                void act(
                  () => adminApi.patch(`/products/${p.id}`, { active: !p.active }),
                  p.active ? "Hidden from the shop." : "On the shop now.",
                );
              }}
            >
              {p.active ? "Hide from shop" : "Show on shop"}
            </Button>
          </div>
        }
      />
      {msg && (
        <div className="mb-4">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        <Details key={`d-${p.id}-${p.mrpPaise}-${p.name}`} p={p} busy={busy} act={act} />
        <div className="space-y-4">
          <Photos key={`i-${p.images.map((i) => i.key).join()}`} p={p} busy={busy} act={act} />
          <Variants
            key={`v-${p.variants.map((v) => `${v.sku}${v.active}`).join()}`}
            p={p}
            busy={busy}
            act={act}
          />
        </div>
      </div>
    </>
  );
}

type Act = (fn: () => Promise<unknown>, ok: string) => Promise<void>;

function Details({ p, busy, act }: { p: Product; busy: boolean; act: Act }) {
  const [f, setF] = useState({
    name: p.name,
    description: p.description,
    mrp: String(p.mrpPaise / 100),
    hsn: p.hsn,
    popularity: String(p.popularity),
    keywords: p.keywords,
    sellsInPacks: p.sellsInPacks,
    accordions: p.accordions,
  });
  const setAcc = (i: number, patch: Partial<{ title: string; body: string }>) =>
    setF({ ...f, accordions: f.accordions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });

  return (
    <Card title="Details & price">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const mrpPaise = Math.round(Number(f.mrp) * 100);
          if (
            mrpPaise !== p.mrpPaise &&
            !window.confirm(`Change the MRP from ${rupees(p.mrpPaise)} to ${rupees(mrpPaise)}?`)
          )
            return;
          void act(
            () =>
              adminApi.patch(`/products/${p.id}`, {
                name: f.name,
                description: f.description,
                mrpPaise,
                hsn: f.hsn,
                popularity: Number(f.popularity),
                keywords: f.keywords,
                sellsInPacks: f.sellsInPacks,
                accordions: f.accordions.filter((a) => a.title.trim() && a.body.trim()),
              }),
            "Saved. The shop updates within a minute.",
          );
        }}
      >
        <Field label="Name">
          <input
            required
            minLength={2}
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
            className={inputClass}
          />
        </Field>
        <Field label="Description">
          <textarea
            rows={4}
            value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })}
            className={inputClass}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="MRP (₹, per piece)" hint="Incl. GST. The sale is set under Pricing.">
            <input
              required
              type="number"
              min={1}
              step="1"
              value={f.mrp}
              onChange={(e) => setF({ ...f, mrp: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="HSN code">
            <input
              required
              pattern="\d{4,8}"
              value={f.hsn}
              onChange={(e) => setF({ ...f, hsn: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Sort order" hint="Lower shows first">
            <input
              type="number"
              min={0}
              max={1000}
              value={f.popularity}
              onChange={(e) => setF({ ...f, popularity: e.target.value })}
              className={inputClass}
            />
          </Field>
        </div>
        <Field label="Search words" hint="Extra words people might search for">
          <input
            value={f.keywords}
            onChange={(e) => setF({ ...f, keywords: e.target.value })}
            className={inputClass}
          />
        </Field>
        <label className="flex items-center gap-2 text-[13px]">
          <input
            type="checkbox"
            checked={f.sellsInPacks}
            onChange={(e) => setF({ ...f, sellsInPacks: e.target.checked })}
          />
          Offer 3-packs and the Refill Plan
        </label>

        <fieldset className="space-y-3">
          <legend className="text-[12px] font-medium">Info sections on the product page</legend>
          {f.accordions.map((a, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-line p-3">
              <div className="flex gap-2">
                <input
                  value={a.title}
                  onChange={(e) => setAcc(i, { title: e.target.value })}
                  className={inputClass}
                  placeholder="Title, e.g. Fabric & care"
                />
                <Button
                  variant="ghost"
                  onClick={() => setF({ ...f, accordions: f.accordions.filter((_, j) => j !== i) })}
                >
                  Remove
                </Button>
              </div>
              <textarea
                rows={3}
                value={a.body}
                onChange={(e) => setAcc(i, { body: e.target.value })}
                className={inputClass}
              />
            </div>
          ))}
          <Button
            variant="ghost"
            onClick={() => setF({ ...f, accordions: [...f.accordions, { title: "", body: "" }] })}
          >
            Add a section
          </Button>
        </fieldset>
        <Button type="submit" disabled={busy}>
          Save details
        </Button>
      </form>
    </Card>
  );
}

function Photos({ p, busy, act }: { p: Product; busy: boolean; act: Act }) {
  const [images, setImages] = useState(p.images);
  const [uploading, setUploading] = useState("");
  const [color, setColor] = useState("");
  const dirty = JSON.stringify(images) !== JSON.stringify(p.images);
  const colorsOnProduct = p.palette.filter((c) => p.variants.some((v) => v.color === c.id));

  const move = (i: number, d: -1 | 1) => {
    const next = [...images];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    setImages(next);
  };

  async function upload(files: FileList) {
    for (const [n, file] of [...files].entries()) {
      setUploading(`Uploading ${n + 1} of ${files.length}…`);
      await act(async () => {
        const pre = (
          await adminApi.post<{
            key: string;
            uploadUrl: string;
            method: "PUT";
            headers: Record<string, string>;
          }>("/products/images/presign", { contentType: file.type, size: file.size })
        ).data;
        const res = await fetch(pre.uploadUrl, {
          method: pre.method,
          headers: pre.headers,
          body: file,
          credentials: "include",
        });
        if (!res.ok) throw new Error("Upload failed. Use a JPEG, PNG or WebP under 15 MB.");
        await adminApi.post(`/products/${p.id}/images`, {
          key: pre.key,
          alt: `${p.name}${color ? ` in ${p.palette.find((c) => c.id === color)?.name}` : ""}`,
          color: color || null,
        });
      }, "Photo added.");
    }
    setUploading("");
  }

  return (
    <Card title="Photos">
      <p className="mb-3 text-[12px] text-muted">
        The first photo is the main one. Tag a photo with a colour to show it when that colour is picked.
      </p>
      {images.length === 0 && <p className="mb-3 text-[13px] text-muted">No photos yet.</p>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((img, i) => (
          <li key={img.key} className="rounded-lg border border-line bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img.url} alt={img.alt} className="aspect-square w-full rounded object-cover" />
            <input
              value={img.alt}
              onChange={(e) => setImages(images.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)))}
              className={`${inputClass} mt-2 py-1 text-[12px]`}
              aria-label="Description for screen readers"
              placeholder="What's in the photo"
            />
            <select
              value={img.color ?? ""}
              onChange={(e) =>
                setImages(images.map((x, j) => (j === i ? { ...x, color: e.target.value || null } : x)))
              }
              className={`${inputClass} mt-1 py-1 text-[12px]`}
              aria-label="Colour"
            >
              <option value="">Any colour</option>
              {colorsOnProduct.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="mt-1 flex justify-between text-[12px]">
              <button
                type="button"
                onClick={() => move(i, -1)}
                disabled={i === 0}
                className="px-1 disabled:opacity-30"
                aria-label="Move earlier"
              >
                ←
              </button>
              <button
                type="button"
                onClick={() => setImages(images.filter((_, j) => j !== i))}
                className="text-accent"
              >
                Remove
              </button>
              <button
                type="button"
                onClick={() => move(i, 1)}
                disabled={i === images.length - 1}
                className="px-1 disabled:opacity-30"
                aria-label="Move later"
              >
                →
              </button>
            </div>
          </li>
        ))}
      </ul>
      {dirty && (
        <div className="mt-3 flex gap-2">
          <Button
            disabled={busy}
            onClick={() =>
              void act(
                () =>
                  adminApi.put(`/products/${p.id}/images`, {
                    images: images.map(({ key, alt, color }) => ({ key, alt, color })),
                  }),
                "Photos saved.",
              )
            }
          >
            Save photo changes
          </Button>
          <Button variant="ghost" onClick={() => setImages(p.images)}>
            Undo
          </Button>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
        <Field label="Colour for new photos">
          <select value={color} onChange={(e) => setColor(e.target.value)} className={`${inputClass} w-auto`}>
            <option value="">Any colour</option>
            {colorsOnProduct.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <label
          className={`inline-flex cursor-pointer items-center rounded-lg bg-ink px-3.5 py-2 text-[13px] text-white ${busy || dirty ? "pointer-events-none opacity-50" : ""}`}
        >
          {uploading || "Upload photos"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            disabled={busy || dirty}
            onChange={(e) => {
              if (e.target.files?.length) void upload(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        {dirty && <span className="text-[11px] text-muted">Save or undo your photo changes first.</span>}
      </div>
    </Card>
  );
}

function Variants({ p, busy, act }: { p: Product; busy: boolean; act: Act }) {
  const [state, setState] = useState(() => Object.fromEntries(p.variants.map((v) => [v.sku, v.active])));
  const [add, setAdd] = useState<{ colors: string[]; sizes: string[] }>({ colors: [], sizes: [] });
  const colors = p.palette.filter((c) => p.variants.some((v) => v.color === c.id));
  const sizes = p.sizes.filter((s) => p.variants.some((v) => v.size === s));
  const changed = p.variants.filter((v) => state[v.sku] !== v.active);
  const toggle = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  if (p.kind !== "brief") {
    return (
      <Card title="Options">
        <p className="text-[13px] text-muted">One option ({p.variants[0]?.sku}).</p>
      </Card>
    );
  }

  return (
    <Card title="Colours & sizes on sale">
      <p className="mb-3 text-[12px] text-muted">
        Ticked = on sale. The number is stock available (change it under Inventory).
      </p>
      <div className="overflow-x-auto">
        <table className="text-[12px]">
          <thead>
            <tr>
              <th />
              {sizes.map((s) => (
                <th key={s} className="px-2 pb-2 font-normal text-muted">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {colors.map((c) => (
              <tr key={c.id}>
                <td className="whitespace-nowrap pr-3">
                  <span
                    className="mr-1.5 inline-block h-3 w-3 rounded-full border border-line align-middle"
                    style={{ background: c.hex }}
                  />
                  {c.name}
                </td>
                {sizes.map((s) => {
                  const v = p.variants.find((x) => x.color === c.id && x.size === s);
                  return (
                    <td key={s} className="px-2 py-1 text-center">
                      {v ? (
                        <label className="flex flex-col items-center gap-0.5" title={v.sku}>
                          <input
                            type="checkbox"
                            checked={!!state[v.sku]}
                            onChange={(e) => setState({ ...state, [v.sku]: e.target.checked })}
                          />
                          <span className={v.available > 0 ? "text-muted" : "text-accent"}>
                            {v.available}
                          </span>
                        </label>
                      ) : (
                        <span className="text-muted">·</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!!changed.length && (
        <div className="mt-3 flex gap-2">
          <Button
            disabled={busy}
            onClick={() =>
              void act(
                () =>
                  adminApi.put(`/products/${p.id}/variants`, {
                    variants: changed.map((v) => ({ sku: v.sku, active: !!state[v.sku] })),
                  }),
                "Saved what's on sale.",
              )
            }
          >
            Save ({changed.length} change{changed.length > 1 ? "s" : ""})
          </Button>
          <Button
            variant="ghost"
            onClick={() => setState(Object.fromEntries(p.variants.map((v) => [v.sku, v.active])))}
          >
            Undo
          </Button>
        </div>
      )}

      <div className="mt-5 border-t border-line pt-4">
        <p className="mb-2 text-[12px] font-medium">Add colours or sizes</p>
        <div className="flex flex-wrap gap-2">
          {p.palette.map((c) => (
            <label
              key={c.id}
              className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-[12px]"
            >
              <input
                type="checkbox"
                checked={add.colors.includes(c.id)}
                onChange={() => setAdd({ ...add, colors: toggle(add.colors, c.id) })}
              />
              {c.name}
            </label>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {p.sizes.map((s) => (
            <label
              key={s}
              className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-[12px]"
            >
              <input
                type="checkbox"
                checked={add.sizes.includes(s)}
                onChange={() => setAdd({ ...add, sizes: toggle(add.sizes, s) })}
              />
              {s}
            </label>
          ))}
        </div>
        <Button
          variant="ghost"
          className="mt-3"
          disabled={busy || !add.colors.length || !add.sizes.length}
          onClick={() =>
            void act(async () => {
              await adminApi.post(`/products/${p.id}/variants`, add);
              setAdd({ colors: [], sizes: [] });
            }, "Added. They start with 0 stock: add stock under Inventory.")
          }
        >
          Add these combinations
        </Button>
      </div>
    </Card>
  );
}
