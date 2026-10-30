"use client";

import { useState } from "react";
import { formatPrice, photoFor } from "@/lib/catalog";
import type { Summary } from "@/lib/pricing";
import { setCoupon, useCart, useCoupon, type CartItem } from "@/lib/store";
import ImagePlaceholder from "./ImagePlaceholder";

// Building blocks for the "Order summary" panel on cart, checkout and confirmation.

export function ItemThumb({ item, className = "" }: { item: CartItem; className?: string }) {
  return (
    <ImagePlaceholder
      label={item.title.split(" · ")[0]}
      src={item.variant ? photoFor(item.variant.color) : undefined}
      sizes="80px"
      className={className}
    />
  );
}

export function SummaryItems({ items, noteFor }: { items: CartItem[]; noteFor?: (i: CartItem) => string | undefined }) {
  return (
    <ul className="space-y-4">
      {items.map((item) => (
        <li key={item.id} className="grid grid-cols-[56px_1fr_auto] gap-3 text-xs">
          <ItemThumb item={item} className="aspect-[4/5] w-full" />
          <div>
            <p className="font-medium">{item.title}</p>
            <p className="mt-0.5 text-muted">{item.detail}</p>
            {(noteFor?.(item) ?? item.note) && <p className="mt-0.5 text-accent">{noteFor?.(item) ?? item.note}</p>}
            <p className="mt-1.5 text-muted">Qty {item.qty}</p>
          </div>
          <div className="text-right">
            <p>{formatPrice(item.unitPrice * item.qty)}</p>
            {item.mrp && item.mrp > item.unitPrice && (
              <>
                <s className="mt-0.5 block text-[10px] text-muted">{formatPrice(item.mrp * item.qty)}</s>
                <p className="mt-0.5 text-[10px] text-success">Save {formatPrice((item.mrp - item.unitPrice) * item.qty)}</p>
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CouponForm() {
  const applied = useCoupon();
  const { quote } = useCart();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function apply() {
    if (!code.trim()) return;
    setBusy(true);
    const problem = await setCoupon(code.trim());
    setBusy(false);
    setError(problem);
    if (!problem) setCode("");
  }

  if (applied) {
    // Still saved on the cart but no longer valid (e.g. the cart dropped under a minimum).
    const notApplied = quote?.couponError && !quote.coupon;
    return (
      <div>
        <div className="flex items-center justify-between border border-success/40 bg-success/5 px-3 py-3 text-xs">
          <span>
            <span className="font-mono text-success">{applied}</span>
            <span className="text-muted"> · {quote?.coupon?.label ?? "applied"}{quote?.coupon ? " applied" : ""}</span>
          </span>
          <button type="button" onClick={() => void setCoupon(null)} className="link-underline text-muted hover:text-ink">
            Remove
          </button>
        </div>
        {notApplied && <p className="mt-2 text-xs text-accent">{quote!.couponError!.message}</p>}
      </div>
    );
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void apply();
            }
          }}
          placeholder="Coupon code"
          aria-label="Coupon code"
          aria-invalid={!!error}
          className="min-w-0 flex-1 border border-line bg-white/60 px-3 py-3 text-[13px] placeholder:text-muted focus:border-ink focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void apply()}
          disabled={busy}
          className="border border-ink/60 bg-white/60 px-5 text-xs hover:border-ink hover:bg-white disabled:opacity-60"
        >
          {busy ? "Checking…" : "Apply"}
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-accent">{error}</p>}
    </div>
  );
}

export function SummaryTotals({ summary }: { summary: Summary }) {
  return (
    <dl className="space-y-3 text-xs">
      {summary.rows.map((r) => (
        <div key={r.label} className="flex justify-between">
          <dt>{r.label}</dt>
          <dd className={r.tone === "saving" ? "text-ink" : ""}>
            {r.amount < 0 ? `−${formatPrice(-r.amount)}` : formatPrice(r.amount)}
          </dd>
        </div>
      ))}
      <div className="flex justify-between">
        <dt>Delivery</dt>
        <dd>{summary.delivery ? formatPrice(summary.delivery) : "Free"}</dd>
      </div>
      <div className="border-t border-line pt-4">
        <div className="flex items-baseline justify-between">
          <dt className="text-[15px] font-medium">Total</dt>
          <dd className="font-serif text-2xl">{formatPrice(summary.total)}</dd>
        </div>
        <p className="mt-1 text-right text-[10px] text-muted">Inclusive of all taxes (GST)</p>
      </div>
    </dl>
  );
}

export function TrustNotes() {
  return (
    <div className="space-y-1.5 text-[11px] text-ink/70">
      <p>Hygiene product: no returns · damaged in transit? Tell us within 48 hours</p>
      <p>Secure payments by Razorpay</p>
    </div>
  );
}
