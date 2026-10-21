"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useState } from "react";
import AuthPanel from "@/components/AuthPanel";
import { CouponForm, SummaryItems, SummaryTotals, TrustNotes } from "@/components/OrderSummary";
import { formatPrice } from "@/lib/catalog";
import { INDIAN_STATES, type PlaceAddress } from "@/lib/places";
import { COD_FEE, EXPRESS_FEE, STANDARD_FEE, summarize, type Shipping, type Summary } from "@/lib/pricing";
import {
  clearCart,
  saveLastOrder,
  setCoupon,
  useAddresses,
  useCart,
  useCoupon,
  useProfile,
  useSignedIn,
  type Address,
} from "@/lib/store";
import { AddressSearch, LocateIcon, useCurrentLocation, type Detected } from "@/components/AddressSearch";
import { arrives, useToday } from "./delivery";

type AddrField = "name" | "pin" | "building" | "area" | "city" | "state";
type Addr = Record<AddrField, string>;
type PayMethod = "upi" | "card" | "netbanking" | "wallet" | "emi" | "cod";

const PAY_METHODS: { id: PayMethod; title: string; detail: string; badges?: string[] }[] = [
  { id: "upi", title: "UPI", detail: "Google Pay, PhonePe, Paytm, BHIM or any UPI app", badges: ["GPay", "PhonePe", "Paytm"] },
  { id: "card", title: "Credit / debit card", detail: "All major cards accepted", badges: ["Visa", "Mastercard", "RuPay"] },
  { id: "netbanking", title: "Net banking", detail: "All major Indian banks", badges: ["SBI", "HDFC", "ICICI", "Axis"] },
  { id: "wallet", title: "Wallets", detail: "Paytm, Amazon Pay, Mobikwik" },
  { id: "emi", title: "EMI / Pay later", detail: "No-cost EMI on cards above ₹3,000 · Simpl, LazyPay" },
  { id: "cod", title: "Cash on delivery", detail: `₹${COD_FEE} COD handling fee · not available on Refill Plans` },
];

const BANKS = ["SBI", "HDFC Bank", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank", "Yes Bank", "Bank of Baroda", "Punjab National Bank"];
const WALLETS = ["Paytm", "Amazon Pay", "Mobikwik"];
const PAY_LATER = ["Card EMI", "Simpl", "LazyPay"];

const ADDRESS_TYPES = ["Home", "Work", "Other"] as const;

const digits = (s: string) => s.replace(/\D/g, "");
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
const isMobile = (s: string) => {
  const d = digits(s);
  return /^[6-9]\d{9}$/.test(d) || /^91[6-9]\d{9}$/.test(d);
};
const isPin = (s: string) => /^[1-9]\d{5}$/.test(s.trim());
const isUpi = (s: string) => /^[\w.-]{2,256}@[a-zA-Z]{2,64}$/.test(s.trim());

const inputBase =
  "mt-1.5 w-full border bg-white/60 px-3 py-3 text-[13px] text-ink placeholder:text-muted focus:outline-none";

function SectionTitle({ n, title, aside }: { n: string; title: string; aside?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <h2 className="flex items-baseline gap-3 font-serif text-3xl">
        <span className="font-mono text-[11px] text-accent">{n}</span>
        {title}
      </h2>
      {aside}
    </div>
  );
}

function Radio({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${checked ? "border-ink" : "border-muted/60"}`}
    >
      {checked && <span className="h-2 w-2 rounded-full bg-ink" />}
    </span>
  );
}

export default function CheckoutForm() {
  const router = useRouter();
  const profile = useProfile();
  const saved = useAddresses();
  const { items } = useCart();
  const coupon = useCoupon();
  const today = useToday();
  const signedIn = useSignedIn();

  const [email, setEmail] = useState(profile.email);
  const [phone, setPhone] = useState(profile.phone);
  const [addr, setAddr] = useState<Addr>({
    name: `${profile.firstName} ${profile.lastName}`.trim(),
    pin: "",
    building: "",
    area: "",
    city: "",
    state: "",
  });
  const [addrType, setAddrType] = useState<(typeof ADDRESS_TYPES)[number]>("Home");
  const [autofilled, setAutofilled] = useState<AddrField[]>([]);
  const [detected, setDetected] = useState<Detected | null>(null);
  const [showSaved, setShowSaved] = useState(false);

  const [shipping, setShipping] = useState<Shipping>("standard");
  const [method, setMethod] = useState<PayMethod>("upi");
  const [upiId, setUpiId] = useState("");
  const [upiVerified, setUpiVerified] = useState(false);
  const [card, setCard] = useState({ number: "", expiry: "", cvv: "", name: "" });
  const [bank, setBank] = useState("");
  const [wallet, setWallet] = useState(WALLETS[0]);
  const [payLater, setPayLater] = useState(PAY_LATER[0]);

  const [submitted, setSubmitted] = useState(false);
  const [processing, setProcessing] = useState(false);

  // Activity keeps this page alive (hidden) after navigating away; start fresh
  // next time so a placed order doesn't leave the form stuck on "Processing".
  useLayoutEffect(
    () => () => {
      setProcessing(false);
      setSubmitted(false);
      setShowSaved(false);
    },
    [],
  );

  const hasRefill = items.some((i) => i.discount === "refill");
  const cod = method === "cod";
  const summary = summarize(items, { coupon, shipping, cod });

  const geo = useCurrentLocation((d) => {
    setDetected(d);
    fillAddress(d.address);
  });

  function fillAddress(a: PlaceAddress & { name?: string }) {
    const next: Partial<Addr> = {
      building: a.building ?? "",
      area: a.area,
      city: a.city,
      state: a.state,
      pin: a.pin,
      ...(a.name ? { name: a.name } : {}),
    };
    setAddr((cur) => ({ ...cur, ...next }));
    setAutofilled((Object.keys(next) as AddrField[]).filter((k) => next[k]));
  }

  function pickSaved(a: Address) {
    setShowSaved(false);
    setDetected(null);
    setAddrType(a.label === "Home" || a.label === "Work" ? a.label : a.label === "Office" ? "Work" : "Other");
    fillAddress({ name: a.name, building: a.street, area: a.area, city: a.city, state: a.state, pin: a.pin });
  }

  function setField(k: AddrField, v: string) {
    setAddr((cur) => ({ ...cur, [k]: v }));
    setAutofilled((cur) => cur.filter((f) => f !== k));
  }

  function resetDetected() {
    setDetected(null);
    setAddr((cur) => ({ ...cur, pin: "", building: "", area: "", city: "", state: "" }));
    setAutofilled([]);
  }

  // Validation
  const cardDigits = digits(card.number);
  const errors: Partial<Record<string, string>> = {
    email: !isEmail(email) ? "Enter a valid email" : undefined,
    phone: !isMobile(phone) ? "Enter a 10-digit Indian mobile number" : undefined,
    name: !addr.name.trim() ? "Required" : undefined,
    pin: !isPin(addr.pin) ? "Enter a 6-digit PIN code" : undefined,
    building: !addr.building.trim() ? "Required: flat, house no. or building name" : undefined,
    area: !addr.area.trim() ? "Required" : undefined,
    city: !addr.city.trim() ? "Required" : undefined,
    state: !addr.state ? "Select a state" : undefined,
    upi: method === "upi" && !isUpi(upiId) ? "Enter a UPI ID like name@okhdfc" : undefined,
    card:
      method === "card" &&
      (cardDigits.length < 15 ||
        !/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.expiry) ||
        !/^\d{3,4}$/.test(card.cvv) ||
        !card.name.trim())
        ? "Check your card details"
        : undefined,
    bank: method === "netbanking" && !bank ? "Choose your bank" : undefined,
    cod: cod && hasRefill ? "Cash on delivery isn't available for Refill Plans" : undefined,
  };
  // Show an error once the form was submitted; the flat/building hint also
  // shows as soon as the rest of the address was auto-filled.
  const errorFor = (k: string) =>
    submitted || (k === "building" && autofilled.length > 0) ? errors[k] : undefined;

  function fieldClass(k: AddrField) {
    if (errorFor(k)) return `${inputBase} border-accent`;
    if (autofilled.includes(k)) return `${inputBase} border-success/60 bg-success/[0.04]`;
    return `${inputBase} border-line focus:border-ink`;
  }

  function paymentLabel() {
    switch (method) {
      case "upi":
        return `UPI · ${upiId.trim()}`;
      case "card":
        return `Card •••• ${cardDigits.slice(-4)}`;
      case "netbanking":
        return `Net banking · ${bank}`;
      case "wallet":
        return `Wallet · ${wallet}`;
      case "emi":
        return `Pay later · ${payLater}`;
      case "cod":
        return "Cash on delivery";
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    const firstError = Object.keys(errors).find((k) => errors[k]);
    if (firstError) {
      document.querySelector(`[data-field="${firstError}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setProcessing(true);
    // No payment gateway yet: simulate Razorpay. Swap for the Razorpay Checkout flow.
    await new Promise((r) => setTimeout(r, 1200));
    const ref = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) =>
      "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"[b % 56],
    ).join("");
    saveLastOrder({
      id: `ES-${20000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 80000)}`,
      placedAt: new Date().toISOString(),
      items,
      coupon,
      shipping,
      cod,
      contact: { name: addr.name.trim(), email: email.trim(), phone: phone.trim() },
      address: [addr.building, addr.area, `${addr.city}, ${addr.state} ${addr.pin}`].map((s) => s.trim()).join(", "),
      delivery: `${today ? arrives(today, shipping) : ""} · ${shipping === "express" ? "Express" : "Standard"} (${
        summary.delivery ? formatPrice(summary.delivery) : "free"
      })`,
      payment: paymentLabel(),
      paymentRef: cod ? "" : `pay_${ref}`,
    });
    router.push("/checkout/confirmation");
    clearCart();
    setCoupon(null);
  }

  if (!signedIn && items.length > 0) {
    return (
      <div className="mx-auto grid max-w-[1440px] lg:grid-cols-[1.5fr_1fr]">
        <div className="px-6 pb-20 pt-12 md:px-14 lg:pr-12">
          <AuthPanel
            title="Log in to check out"
            subtitle="Your cart is saved. Log in or create an account to continue. You'll come straight back here."
            action="continue to checkout"
            onDone={() => window.scrollTo({ top: 0 })}
          />
        </div>
        <SummaryAside summary={summary} />
      </div>
    );
  }

  if (items.length === 0 && !processing) {
    return (
      <div className="mx-auto max-w-md px-6 py-28 text-center">
        <h1 className="font-serif text-5xl">Your cart is empty</h1>
        <p className="mt-4 text-[13px] text-ink/80">Add a pair or two before checking out.</p>
        <Link href="/shop" className="mt-8 inline-block bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85">
          Shop boxer briefs
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-[1440px] lg:grid-cols-[1.5fr_1fr]">
      <form onSubmit={submit} noValidate className="px-6 pb-20 pt-10 md:px-14 lg:pr-12">
        <div className="mx-auto max-w-[640px] space-y-14 lg:ml-0">
          {/* 01 Contact */}
          <section>
            <SectionTitle n="01" title="Contact" aside={<p className="text-xs text-muted">Signed in as {profile.firstName}</p>} />
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-ink/80" data-field="email">
                Email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  className={`${inputBase} ${errorFor("email") ? "border-accent" : "border-line focus:border-ink"}`}
                />
                {errorFor("email") && <span className="mt-1 block text-accent">{errorFor("email")}</span>}
              </label>
              <label className="block text-xs text-ink/80" data-field="phone">
                Mobile number
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="+91 98765 43210"
                  className={`${inputBase} ${errorFor("phone") ? "border-accent" : "border-line focus:border-ink"}`}
                />
                {errorFor("phone") && <span className="mt-1 block text-accent">{errorFor("phone")}</span>}
              </label>
            </div>
            <p className="mt-2 text-[11px] text-muted">Order updates on email, SMS and WhatsApp.</p>
          </section>

          {/* 02 Delivery address */}
          <section>
            <SectionTitle
              n="02"
              title="Delivery address"
              aside={
                saved.length > 0 && (
                  <div className="relative">
                    <button
                      type="button"
                      aria-expanded={showSaved}
                      onClick={() => setShowSaved((s) => !s)}
                      className="link-underline text-xs"
                    >
                      Use saved address
                    </button>
                    {showSaved && (
                      <ul className="absolute right-0 top-full z-30 mt-2 w-72 border border-ink bg-bg shadow-lg">
                        {saved.map((a) => (
                          <li key={a.id}>
                            <button
                              type="button"
                              onClick={() => pickSaved(a)}
                              className="block w-full border-b border-line px-4 py-3 text-left text-xs hover:bg-surface"
                            >
                              <span className="font-medium">{a.label}</span>
                              {a.isDefault && <span className="ml-2 text-[10px] text-muted">Default</span>}
                              <span className="mt-1 block text-muted">
                                {a.street}, {a.area}, {a.city} {a.pin}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              }
            />

            <div className="mt-5 space-y-4">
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
                  <button type="button" onClick={resetDetected} className="link-underline text-ink/80">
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
                    <span className="flex-1">
                      {geo.status === "locating" ? "Finding your location…" : "Use my current location"}
                    </span>
                    <span className="text-[11px] text-muted">Auto-fills address &amp; PIN</span>
                  </button>
                  {geo.status === "error" && <p className="text-xs text-accent">{geo.message}</p>}
                  <AddressSearch
                    onPick={(a) => {
                      setDetected(null);
                      fillAddress(a);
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
                <label className="block text-xs text-ink/80" data-field="name">
                  Full name
                  <input value={addr.name} onChange={(e) => setField("name", e.target.value)} autoComplete="name" className={fieldClass("name")} />
                  {errorFor("name") && <span className="mt-1 block text-accent">{errorFor("name")}</span>}
                </label>
                <label className="block text-xs text-ink/80" data-field="pin">
                  PIN code
                  <input
                    value={addr.pin}
                    onChange={(e) => setField("pin", digits(e.target.value).slice(0, 6))}
                    inputMode="numeric"
                    autoComplete="postal-code"
                    placeholder="PIN code"
                    className={fieldClass("pin")}
                  />
                  {errorFor("pin") && <span className="mt-1 block text-accent">{errorFor("pin")}</span>}
                </label>
              </div>
              <label className="block text-xs text-ink/80" data-field="building">
                Flat, house no., building
                <input
                  value={addr.building}
                  onChange={(e) => setField("building", e.target.value)}
                  autoComplete="address-line1"
                  placeholder="Flat, house no., building"
                  className={fieldClass("building")}
                />
              </label>
              <label className="block text-xs text-ink/80" data-field="area">
                Area, street, landmark
                <input
                  value={addr.area}
                  onChange={(e) => setField("area", e.target.value)}
                  autoComplete="address-line2"
                  placeholder="e.g. Military Dairy Farm Rd"
                  className={fieldClass("area")}
                />
                {errorFor("area") && <span className="mt-1 block text-accent">{errorFor("area")}</span>}
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs text-ink/80" data-field="city">
                  City
                  <input
                    value={addr.city}
                    onChange={(e) => setField("city", e.target.value)}
                    autoComplete="address-level2"
                    placeholder="City"
                    className={fieldClass("city")}
                  />
                  {errorFor("city") && <span className="mt-1 block text-accent">{errorFor("city")}</span>}
                </label>
                <label className="block text-xs text-ink/80" data-field="state">
                  State
                  <select
                    value={addr.state}
                    onChange={(e) => setField("state", e.target.value)}
                    autoComplete="address-level1"
                    className={`${fieldClass("state")} cursor-pointer ${addr.state ? "" : "text-muted"}`}
                  >
                    <option value="">Select state</option>
                    {INDIAN_STATES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  {errorFor("state") && <span className="mt-1 block text-accent">{errorFor("state")}</span>}
                </label>
              </div>
              {errorFor("building") && <p className="text-xs text-accent">{errorFor("building")}</p>}
              <div className="flex gap-1.5" role="radiogroup" aria-label="Address type">
                {ADDRESS_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={addrType === t}
                    onClick={() => setAddrType(t)}
                    className={`border px-3 py-2 text-xs ${
                      addrType === t ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 03 Delivery */}
          <section>
            <SectionTitle n="03" title="Delivery" />
            <div className="mt-5 space-y-2" role="radiogroup" aria-label="Delivery speed">
              {(["standard", "express"] as const).map((s) => {
                const fee = s === "express" ? EXPRESS_FEE : summary.freeDelivery ? 0 : STANDARD_FEE;
                return (
                  <label
                    key={s}
                    className={`flex cursor-pointer items-center gap-4 border px-4 py-4 text-[13px] ${
                      shipping === s ? "border-ink bg-white/50" : "border-line hover:border-ink/60"
                    }`}
                  >
                    <input
                      type="radio"
                      name="shipping"
                      checked={shipping === s}
                      onChange={() => setShipping(s)}
                      className="sr-only"
                    />
                    <Radio checked={shipping === s} />
                    <span className="flex-1">
                      {s === "express" ? "Express" : "Standard"}
                      {today && <span className="text-ink/70"> · arrives {arrives(today, s)}</span>}
                    </span>
                    <span>{fee ? formatPrice(fee) : "Free"}</span>
                  </label>
                );
              })}
            </div>
          </section>

          {/* 04 Payment */}
          <section>
            <SectionTitle n="04" title="Payment" />
            <div className="mt-5 space-y-2" role="radiogroup" aria-label="Payment method">
              {PAY_METHODS.map((m) => {
                const selected = method === m.id;
                const disabled = m.id === "cod" && hasRefill;
                return (
                  <div key={m.id} className={`border ${selected ? "border-ink bg-white/50" : "border-line"} ${disabled ? "opacity-50" : ""}`}>
                    <label className={`flex items-center gap-4 px-4 py-4 ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`}>
                      <input
                        type="radio"
                        name="payment"
                        checked={selected}
                        disabled={disabled}
                        onChange={() => setMethod(m.id)}
                        className="sr-only"
                      />
                      <Radio checked={selected} />
                      <span className="flex-1">
                        <span className="block text-[13px]">{m.title}</span>
                        <span className="mt-0.5 block text-[11px] text-muted">{m.detail}</span>
                      </span>
                      {m.badges && (
                        <span className="hidden gap-1.5 sm:flex">
                          {m.badges.map((b) => (
                            <span key={b} className="border border-line bg-white/70 px-1.5 py-1 font-mono text-[9px] uppercase">
                              {b}
                            </span>
                          ))}
                        </span>
                      )}
                    </label>

                    {selected && m.id === "upi" && (
                      <div className="border-t border-line px-4 pb-4 pt-3 text-xs" data-field="upi">
                        <label className="block text-ink/80">
                          UPI ID
                          <div className="mt-1.5 flex gap-2">
                            <input
                              value={upiId}
                              onChange={(e) => {
                                setUpiId(e.target.value);
                                setUpiVerified(false);
                              }}
                              placeholder="yourname@okhdfc"
                              autoComplete="off"
                              className={`min-w-0 flex-1 border bg-white/60 px-3 py-3 text-[13px] focus:outline-none ${
                                errorFor("upi") ? "border-accent" : "border-line focus:border-ink"
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => setUpiVerified(isUpi(upiId))}
                              className="border border-ink/60 px-4 hover:border-ink hover:bg-white"
                            >
                              {upiVerified ? "Verified ✓" : "Verify"}
                            </button>
                          </div>
                        </label>
                        {errorFor("upi") ? (
                          <p className="mt-2 text-accent">{errorFor("upi")}</p>
                        ) : upiVerified ? (
                          <p className="mt-2 text-success">UPI ID looks good. You&apos;ll approve the payment in your UPI app.</p>
                        ) : (
                          <p className="mt-2 text-muted">Or scan a QR code on the next step.</p>
                        )}
                      </div>
                    )}

                    {selected && m.id === "card" && (
                      <div className="grid gap-2 border-t border-line px-4 pb-4 pt-3 text-xs sm:grid-cols-[2fr_1fr_1fr]" data-field="card">
                        <input
                          value={card.number}
                          onChange={(e) =>
                            setCard((c) => ({ ...c, number: digits(e.target.value).slice(0, 16).replace(/(\d{4})(?=\d)/g, "$1 ") }))
                          }
                          placeholder="Card number"
                          inputMode="numeric"
                          autoComplete="cc-number"
                          className={`${inputBase} mt-0 border-line focus:border-ink`}
                        />
                        <input
                          value={card.expiry}
                          onChange={(e) => {
                            const d = digits(e.target.value).slice(0, 4);
                            setCard((c) => ({ ...c, expiry: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }));
                          }}
                          placeholder="MM/YY"
                          inputMode="numeric"
                          autoComplete="cc-exp"
                          className={`${inputBase} mt-0 border-line focus:border-ink`}
                        />
                        <input
                          value={card.cvv}
                          onChange={(e) => setCard((c) => ({ ...c, cvv: digits(e.target.value).slice(0, 4) }))}
                          placeholder="CVV"
                          inputMode="numeric"
                          autoComplete="cc-csc"
                          className={`${inputBase} mt-0 border-line focus:border-ink`}
                        />
                        <input
                          value={card.name}
                          onChange={(e) => setCard((c) => ({ ...c, name: e.target.value }))}
                          placeholder="Name on card"
                          autoComplete="cc-name"
                          className={`${inputBase} mt-0 border-line focus:border-ink sm:col-span-3`}
                        />
                        {errorFor("card") && <p className="text-accent sm:col-span-3">{errorFor("card")}</p>}
                      </div>
                    )}

                    {selected && m.id === "netbanking" && (
                      <div className="border-t border-line px-4 pb-4 pt-3 text-xs" data-field="bank">
                        <select
                          value={bank}
                          onChange={(e) => setBank(e.target.value)}
                          aria-label="Bank"
                          className={`${inputBase} mt-0 cursor-pointer ${errorFor("bank") ? "border-accent" : "border-line focus:border-ink"}`}
                        >
                          <option value="">Choose your bank</option>
                          {BANKS.map((b) => (
                            <option key={b}>{b}</option>
                          ))}
                        </select>
                        {errorFor("bank") && <p className="mt-2 text-accent">{errorFor("bank")}</p>}
                      </div>
                    )}

                    {selected && (m.id === "wallet" || m.id === "emi") && (
                      <div className="flex flex-wrap gap-1.5 border-t border-line px-4 pb-4 pt-3 text-xs">
                        {(m.id === "wallet" ? WALLETS : PAY_LATER).map((w) => {
                          const on = (m.id === "wallet" ? wallet : payLater) === w;
                          return (
                            <button
                              key={w}
                              type="button"
                              aria-pressed={on}
                              onClick={() => (m.id === "wallet" ? setWallet(w) : setPayLater(w))}
                              className={`border px-3 py-2 ${on ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"}`}
                            >
                              {w}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
              {errorFor("cod") && <p className="text-xs text-accent">{errorFor("cod")}</p>}
            </div>
          </section>

          <div>
            <button
              type="submit"
              disabled={processing}
              className="w-full bg-ink py-5 text-[14px] text-white hover:bg-ink/85 disabled:cursor-wait disabled:bg-ink/70"
            >
              {processing
                ? "Processing payment…"
                : cod
                  ? `Place order · ${formatPrice(summary.total)}`
                  : `Pay ${formatPrice(summary.total)} securely`}
            </button>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-muted">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="5" y="11" width="14" height="10" rx="1.5" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
              Payments processed by Razorpay · 256-bit encryption
            </p>
          </div>
        </div>
      </form>

      <SummaryAside summary={summary} />
    </div>
  );
}

function SummaryAside({ summary }: { summary: Summary }) {
  const { items } = useCart();
  return (
    <aside className="bg-surface/60 px-6 py-10 md:px-14 lg:px-10">
      <div className="lg:sticky lg:top-24">
        <h2 className="font-serif text-4xl">Order summary</h2>
        <div className="mt-6">
          <SummaryItems items={items} />
        </div>
        <div className="mt-6 border-b border-line pb-6">
          <CouponForm />
        </div>
        <div className="mt-5">
          <SummaryTotals summary={summary} />
        </div>
        <div className="mt-6 border-t border-line pt-5">
          <TrustNotes />
        </div>
      </div>
    </aside>
  );
}
