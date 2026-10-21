"use client";

import { useState } from "react";
import { STORE_CREDIT, formatDay } from "@/lib/account";
import {
  removeCard,
  saveCard,
  setDefaultCard,
  useAddresses,
  useCards,
  useProfile,
  useRefillPlan,
  type Card,
} from "@/lib/store";
import { Badge, PageHeading, TextAction, inputClass, money, panelClass } from "../ui";

function brandOf(number: string): Card["brand"] {
  if (number.startsWith("4")) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(number)) return "Mastercard";
  if (/^3[47]/.test(number)) return "Amex";
  return "Card";
}

export default function PaymentMethods() {
  const cards = useCards();
  const addresses = useAddresses();
  const plan = useRefillPlan();
  // Card id being edited, "new" for the add form, or null.
  const [editing, setEditing] = useState<string | null>(null);

  const defaultCard = cards.find((c) => c.isDefault);
  const defaultAddress = addresses.find((a) => a.isDefault);

  const billing = [
    {
      label: "Refill Plan charges to",
      value: defaultCard
        ? `${defaultCard.brand} •••• ${defaultCard.last4} · charged ${formatDay(plan.nextShip)}`
        : "No card on file",
    },
    {
      label: "Billing address",
      value: defaultAddress ? `Same as ${defaultAddress.label} address` : "Not set",
    },
    { label: "Store credit", value: money(STORE_CREDIT) },
  ];

  return (
    <div>
      <PageHeading title="Payment" subtitle="Saved cards are encrypted and stored by our payment processor.">
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="bg-ink px-5 py-3 text-xs text-white hover:bg-ink/85"
        >
          Add card
        </button>
      </PageHeading>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {cards.map((c) =>
          editing === c.id ? (
            <CardForm key={c.id} initial={c} onDone={() => setEditing(null)} />
          ) : (
            <section key={c.id} className={`${panelClass} p-6 ${c.isDefault ? "!border-ink" : ""}`}>
              <div className="flex items-center justify-between">
                <h2 className="eyebrow !text-ink">{c.brand}</h2>
                <Badge tone={c.isDefault ? "solid" : "outline"}>{c.isDefault ? "Default" : "Backup"}</Badge>
              </div>
              <p className="mt-6 font-mono text-xl tracking-[0.08em]" aria-label={`Card ending ${c.last4}`}>
                •••• •••• •••• {c.last4}
              </p>
              <div className="mt-5 flex justify-between text-xs text-ink/80">
                <span>{c.name}</span>
                <span>Expires {c.expiry}</span>
              </div>
              <div className="mt-5 flex gap-5 border-t border-line pt-4">
                <TextAction underline onClick={() => setEditing(c.id)}>
                  Edit
                </TextAction>
                <TextAction disabled={c.isDefault} onClick={() => setDefaultCard(c.id)}>
                  {c.isDefault ? "Default" : "Set as default"}
                </TextAction>
                <TextAction
                  onClick={() => {
                    if (confirm(`Remove the ${c.brand} ending ${c.last4}?`)) removeCard(c.id);
                  }}
                >
                  Remove
                </TextAction>
              </div>
            </section>
          ),
        )}
        {editing === "new" && <CardForm onDone={() => setEditing(null)} />}
      </div>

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

function CardForm({ initial, onDone }: { initial?: Card; onDone: () => void }) {
  const profile = useProfile();
  const [number, setNumber] = useState("");
  const [expiry, setExpiry] = useState(initial?.expiry ?? "");
  const [name, setName] = useState(initial?.name ?? `${profile.firstName} ${profile.lastName}`.trim());

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (initial) {
      saveCard({ ...initial, expiry, name });
    } else {
      const digits = number.replace(/\D/g, "");
      saveCard({
        id: `card-${Date.now()}`,
        brand: brandOf(digits),
        last4: digits.slice(-4),
        name,
        expiry,
        isDefault: false,
      });
    }
    onDone();
  }

  return (
    <form onSubmit={submit} className={`${panelClass} space-y-3 !border-ink p-6`}>
      <h2 className="text-[13px]">{initial ? `Edit ${initial.brand} •••• ${initial.last4}` : "New card"}</h2>
      {!initial && (
        <label className="block text-xs text-muted">
          Card number
          <input
            value={number}
            onChange={(e) =>
              setNumber(
                e.target.value
                  .replace(/\D/g, "")
                  .slice(0, 16)
                  .replace(/(\d{4})(?=\d)/g, "$1 "),
              )
            }
            inputMode="numeric"
            autoComplete="cc-number"
            pattern="(\d{4} ){3}\d{4}"
            title="16-digit card number"
            required
            autoFocus
            className={inputClass}
          />
        </label>
      )}
      <div className="grid grid-cols-[1fr_2fr] gap-3">
        <label className="block text-xs text-muted">
          Expiry
          <input
            value={expiry}
            onChange={(e) => {
              const d = e.target.value.replace(/\D/g, "").slice(0, 4);
              setExpiry(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
            }}
            placeholder="MM/YY"
            inputMode="numeric"
            autoComplete="cc-exp"
            pattern="(0[1-9]|1[0-2])/\d{2}"
            title="MM/YY"
            required
            className={inputClass}
          />
        </label>
        <label className="block text-xs text-muted">
          Name on card
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="cc-name"
            required
            className={inputClass}
          />
        </label>
      </div>
      <div className="flex gap-2 pt-2 text-xs">
        <button type="submit" className="bg-ink px-5 py-2.5 text-white hover:bg-ink/85">
          Save card
        </button>
        <button type="button" onClick={onDone} className="border border-line px-5 py-2.5 hover:border-ink">
          Cancel
        </button>
      </div>
    </form>
  );
}
