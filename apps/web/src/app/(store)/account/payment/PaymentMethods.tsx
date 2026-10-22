"use client";

import { useEffect, useState } from "react";
import type { SavedPaymentMethod } from "@eswear/shared";
import { errorMessage } from "@/lib/api/client";
import { accountApi, checkoutApi } from "@/lib/api/shop";
import { useAddresses } from "@/lib/store";
import { Badge, PageHeading, TextAction, money, panelClass } from "../ui";

// Saved cards and UPI IDs live at Razorpay (saved when you tick "Save" in its
// payment window at checkout). SWEAR never stores card numbers.
export default function PaymentMethods() {
  const addresses = useAddresses();
  const [methods, setMethods] = useState<SavedPaymentMethod[] | null>(null);
  const [credit, setCredit] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    checkoutApi.savedMethods().then(
      (m) => current && setMethods(m),
      (err) => {
        if (!current) return;
        setMethods([]);
        setError(errorMessage(err));
      },
    );
    accountApi.storeCredit().then(
      (c) => current && setCredit(c.balance),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [version]);

  async function remove(m: SavedPaymentMethod) {
    if (!confirm(`Remove ${m.display}?`)) return;
    try {
      await checkoutApi.removeMethod(m.id);
      setVersion((v) => v + 1);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const defaultAddress = addresses.find((a) => a.isDefault);
  const billing = [
    { label: "Billing address", value: defaultAddress ? `Same as ${defaultAddress.label} address` : "Not set" },
    { label: "Store credit", value: credit === null ? "…" : money(credit / 100) },
  ];

  return (
    <div>
      <PageHeading title="Payment" subtitle="Cards and UPI IDs are saved and encrypted by Razorpay, our payment processor." />

      {error && <p className="mt-6 text-xs text-accent">{error}</p>}
      {!methods ? (
        <div className="mt-8 min-h-[160px]" aria-busy="true" />
      ) : methods.length === 0 ? (
        <p className="mt-8 border border-dashed border-line px-6 py-10 text-center text-xs text-ink/70">
          No saved payment methods yet. Tick &ldquo;Save card&rdquo; in the payment window at your next checkout.
        </p>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {methods.map((m, i) => (
            <section key={m.id} className={`${panelClass} p-6 ${i === 0 ? "!border-ink" : ""}`}>
              <div className="flex items-center justify-between">
                <h2 className="eyebrow !text-ink">{m.method === "upi" ? "UPI" : (m.brand ?? "Card")}</h2>
                <Badge tone={i === 0 ? "solid" : "outline"}>{i === 0 ? "Most recent" : "Saved"}</Badge>
              </div>
              <p className="mt-6 font-mono text-xl tracking-[0.08em]">
                {m.method === "upi" ? m.display.replace("UPI · ", "") : `•••• •••• •••• ${m.last4 ?? "····"}`}
              </p>
              {m.expiry && <p className="mt-5 text-xs text-ink/80">Expires {m.expiry}</p>}
              <div className="mt-5 flex gap-5 border-t border-line pt-4">
                <TextAction onClick={() => void remove(m)}>Remove</TextAction>
              </div>
            </section>
          ))}
        </div>
      )}

      <section className="mt-14">
        <h2 className="border-b border-ink/70 pb-4 font-serif text-4xl">Billing</h2>
        <dl>
          {billing.map((b) => (
            <div key={b.label} className="flex flex-wrap justify-between gap-2 border-b border-line py-4 text-xs">
              <dt>{b.label}</dt>
              <dd className="text-ink/80">{b.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
