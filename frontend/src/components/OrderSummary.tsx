"use client";

import { useState } from "react";
import { formatPrice, photoFor } from "@/lib/catalog";
import { COUPONS, normalizeCoupon, type Summary } from "@/lib/pricing";
import { setCoupon, useCoupon, type CartItem } from "@/lib/store";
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
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);

  function apply() {
    const c = normalizeCoupon(code);
    setError(!c);
    if (c) {
      setCoupon(c);
      setCode("");
    }
  }

  if (applied) {
    return (
      <div className="flex items-center justify-between border border-success/40 bg-success/5 px-3 py-3 text-xs">
        <span>
          <span className="font-mono text-success">{applied}</span>
          <span className="text-muted"> · {COUPONS[applied]?.label} applied</span>
        </span>
        <button type="button" onClick={() => setCoupon(null)} className="link-underline text-muted hover:text-ink">
          Remove
        </button>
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
            setError(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
          placeholder="Coupon code"
          aria-label="Coupon code"
          aria-invalid={error}
          className="min-w-0 flex-1 border border-line bg-white/60 px-3 py-3 text-[13px] placeholder:text-muted focus:border-ink focus:outline-none"
        />
        <button
          type="button"
          onClick={apply}
          className="border border-ink/60 bg-white/60 px-5 text-xs hover:border-ink hover:bg-white"
        >
          Apply
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-accent">That code isn&apos;t valid. Try SHIELD10.</p>}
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
      <p>60-night wear trial · free returns</p>
      <p>Secure payments by Razorpay</p>
    </div>
  );
}
