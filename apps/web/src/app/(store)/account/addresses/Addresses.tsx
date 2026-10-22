"use client";

import { REFILL_ENABLED } from "@/lib/features";
import { useState } from "react";
import {
  removeAddress,
  saveAddress,
  setDefaultAddress,
  useAddresses,
  useAddressesLoaded,
  useProfile,
  type Address,
} from "@/lib/store";
import { AddressSearch, LocateIcon, useCurrentLocation, type Detected } from "@/components/AddressSearch";
import { INDIAN_STATES, type PlaceAddress } from "@/lib/places";
import { useRefillPlan } from "@/lib/refill";
import { Badge, PageHeading, TextAction, panelClass } from "../ui";

export default function Addresses() {
  const addresses = useAddresses();
  const loaded = useAddressesLoaded();
  // Loads the plan so the "Refill box" badge shows its address.
  useRefillPlan();
  const profile = useProfile();
  // Address id being edited, "new" for the add form, or null.
  const [editing, setEditing] = useState<string | null>(null);

  const blank: Address = {
    id: "new",
    label: "Home",
    name: `${profile.firstName} ${profile.lastName}`.trim(),
    street: "",
    area: "",
    city: "",
    state: "",
    pin: "",
    phone: profile.phone,
    isDefault: false,
    refillBox: false,
  };

  async function save(address: Address) {
    const problem = await saveAddress(address);
    if (!problem) setEditing(null);
    return problem;
  }

  return (
    <div>
      <PageHeading title="Addresses" subtitle={REFILL_ENABLED ? "Where your orders and Refill boxes ship." : "Where your orders ship."}>
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="bg-ink px-5 py-3 text-xs text-white hover:bg-ink/85"
        >
          Add new address
        </button>
      </PageHeading>

      {!loaded && <div className="mt-8 min-h-[200px]" aria-busy="true" />}
      <div className={`mt-8 grid gap-4 md:grid-cols-2 ${loaded ? "" : "hidden"}`}>
        {addresses.map((a) =>
          editing === a.id ? (
            <AddressForm key={a.id} initial={a} onSave={save} onCancel={() => setEditing(null)} />
          ) : (
            <section key={a.id} className={`${panelClass} flex flex-col p-6 ${a.isDefault ? "!border-ink" : ""}`}>
              <div className="flex items-center justify-between">
                <h2 className="text-[13px]">{a.label}</h2>
                {a.isDefault ? (
                  <Badge tone="solid">Default</Badge>
                ) : REFILL_ENABLED && a.refillBox ? (
                  <Badge>Refill box</Badge>
                ) : (
                  <Badge>Saved</Badge>
                )}
              </div>
              <address className="mt-4 flex-1 text-xs not-italic leading-relaxed text-ink/80">
                <span className="text-ink">{a.name}</span>
                <br />
                {a.street}
                <br />
                {a.area}
                <br />
                {a.city}, {a.state} {a.pin}
                <br />
                {a.phone}
              </address>
              <div className="mt-5 flex gap-5 border-t border-line pt-4">
                <TextAction underline onClick={() => setEditing(a.id)}>
                  Edit
                </TextAction>
                <TextAction disabled={a.isDefault} onClick={() => void setDefaultAddress(a.id)}>
                  {a.isDefault ? "Default" : "Set as default"}
                </TextAction>
                <TextAction
                  disabled={addresses.length === 1}
                  onClick={() => {
                    if (confirm(`Remove the ${a.label} address?`)) void removeAddress(a.id);
                  }}
                >
                  Remove
                </TextAction>
              </div>
            </section>
          ),
        )}

        {editing === "new" ? (
          <AddressForm initial={blank} onSave={save} onCancel={() => setEditing(null)} />
        ) : (
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="flex min-h-[200px] flex-col items-center justify-center gap-1 border border-dashed border-[#bdbab2] text-xs text-ink/80 hover:border-ink"
          >
            <span className="text-xl leading-none">+</span>
            Add another address
          </button>
        )}
      </div>
    </div>
  );
}

const LABELS = ["Home", "Work", "Other"];

const ADDR_FIELDS = ["name", "street", "area", "city", "state", "pin"] as const;
type AddrField = (typeof ADDR_FIELDS)[number];

const isPin = (v: string) => /^[1-9]\d{5}$/.test(v.trim());
const isMobile = (v: string) => {
  const d = v.replace(/\D/g, "");
  return /^[6-9]\d{9}$/.test(d) || /^91[6-9]\d{9}$/.test(d);
};

// Same flow as the checkout address step: current location, search with
// suggestions, or manual entry. Auto-filled fields are highlighted.
function AddressForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: Address;
  onSave: (a: Address) => Promise<{ message: string; fields: Record<string, string> } | null>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<{ message: string; fields: Record<string, string> } | null>(null);
  const [autofilled, setAutofilled] = useState<AddrField[]>([]);
  const [detected, setDetected] = useState<Detected | null>(null);
  const [submitted, setSubmitted] = useState(false);

  function fill(a: PlaceAddress) {
    const next: Partial<Address> = { street: a.building ?? "", area: a.area, city: a.city, state: a.state, pin: a.pin };
    setDraft((d) => ({ ...d, ...next }));
    setAutofilled(ADDR_FIELDS.filter((k) => k !== "name" && next[k]));
  }

  const geo = useCurrentLocation((d) => {
    setDetected(d);
    fill(d.address);
  });

  function set(k: keyof Address, v: string) {
    setDraft((d) => ({ ...d, [k]: v }));
    setAutofilled((cur) => cur.filter((f) => f !== k));
  }

  const errors: Partial<Record<keyof Address, string>> = {
    name: !draft.name.trim() ? "Required" : undefined,
    street: !draft.street.trim() ? "Required: flat, house no. or building name" : undefined,
    area: !draft.area.trim() ? "Required" : undefined,
    city: !draft.city.trim() ? "Required" : undefined,
    state: !draft.state ? "Select a state" : undefined,
    pin: !isPin(draft.pin) ? "Enter a 6-digit PIN code" : undefined,
    phone: !isMobile(draft.phone) ? "Enter a 10-digit Indian mobile number" : undefined,
  };
  const errorFor = (k: keyof Address) =>
    submitted || (k === "street" && autofilled.length > 0) ? (errors[k] ?? serverError?.fields[k]) : undefined;

  function fieldClass(k: keyof Address) {
    const base = "mt-1.5 w-full border bg-white/60 px-3 py-2.5 text-[13px] text-ink placeholder:text-muted focus:outline-none";
    if (errorFor(k)) return `${base} border-accent`;
    if (autofilled.includes(k as AddrField)) return `${base} border-success/60 bg-success/[0.04]`;
    return `${base} border-line focus:border-ink`;
  }

  const field = (k: keyof Address, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-xs text-ink/80">
      {label}
      <input
        value={String(draft[k])}
        onChange={(e) => set(k, k === "pin" ? e.target.value.replace(/\D/g, "").slice(0, 6) : e.target.value)}
        className={fieldClass(k)}
        {...props}
      />
      {errorFor(k) && <span className="mt-1 block text-accent">{errorFor(k)}</span>}
    </label>
  );

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
        if (Object.values(errors).some(Boolean)) return;
        setSaving(true);
        void onSave({ ...draft, label: draft.label.trim() || "Other" }).then((problem) => {
          setSaving(false);
          setServerError(problem);
        });
      }}
      className={`${panelClass} space-y-4 !border-ink p-6 md:col-span-2 md:p-8`}
    >
      <h2 className="font-serif text-2xl">{initial.id === "new" ? "New address" : `Edit ${initial.label}`}</h2>

      {detected ? (
        <div className="flex items-center gap-3 border border-success/50 bg-success/5 px-4 py-3 text-xs">
          <span className="text-success">
            <LocateIcon />
          </span>
          <div className="flex-1">
            <p className="text-success">Location detected</p>
            <p className="mt-0.5 text-ink/80">
              {detected.label} · accurate to ~{detected.accuracy} m
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDetected(null);
              setAutofilled([]);
              setDraft((d) => ({ ...d, street: "", area: "", city: "", state: "", pin: "" }));
            }}
            className="link-underline text-ink/80"
          >
            Not right?
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={geo.locate}
            disabled={geo.status === "locating"}
            className="flex w-full items-center gap-3 border border-ink/70 px-4 py-3 text-left text-[13px] hover:bg-white/60 disabled:cursor-wait"
          >
            <LocateIcon />
            <span className="flex-1">{geo.status === "locating" ? "Finding your location…" : "Use my current location"}</span>
            <span className="text-[11px] text-muted">Auto-fills address &amp; PIN</span>
          </button>
          {geo.status === "error" && <p className="text-xs text-accent">{geo.message}</p>}
          <AddressSearch
            onPick={(a) => {
              setDetected(null);
              fill(a);
            }}
          />
          <div className="flex items-center gap-3 text-[11px] text-muted">
            <span className="h-px flex-1 bg-line" />
            or enter manually
            <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {field("name", "Full name", { autoComplete: "name" })}
        {field("pin", "PIN code", { inputMode: "numeric", autoComplete: "postal-code", placeholder: "500011" })}
      </div>
      {field("street", "Flat, house no., building", { autoComplete: "address-line1", placeholder: "FNO 303, Fortune Greenview" })}
      {field("area", "Area, street, landmark", { autoComplete: "address-line2", placeholder: "Military Dairy Farm Rd" })}
      <div className="grid gap-3 sm:grid-cols-2">
        {field("city", "City", { autoComplete: "address-level2", placeholder: "Hyderabad" })}
        <label className="block text-xs text-ink/80">
          State
          <select
            value={draft.state}
            onChange={(e) => set("state", e.target.value)}
            autoComplete="address-level1"
            className={`${fieldClass("state")} cursor-pointer ${draft.state ? "" : "text-muted"}`}
          >
            <option value="">Select state</option>
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          {errorFor("state") && <span className="mt-1 block text-accent">{errorFor("state")}</span>}
        </label>
      </div>
      {field("phone", "Phone", { type: "tel", autoComplete: "tel", placeholder: "+91 98765 43210" })}

      <div>
        <p className="text-xs text-ink/80">Label</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Address label">
          {LABELS.map((l) => {
            const on = draft.label === l;
            return (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set("label", l)}
                className={`border px-3 py-2 text-xs ${on ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"}`}
              >
                {l}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex gap-2 pt-2 text-xs">
        <button type="submit" disabled={saving} className="bg-ink px-5 py-3 text-white hover:bg-ink/85 disabled:bg-ink/70">
          {saving ? "Saving…" : "Save address"}
        </button>
        {serverError && !Object.keys(serverError.fields).length && (
          <p className="self-center text-accent">{serverError.message}</p>
        )}
        <button type="button" onClick={onCancel} className="border border-line px-5 py-3 hover:border-ink">
          Cancel
        </button>
      </div>
    </form>
  );
}
