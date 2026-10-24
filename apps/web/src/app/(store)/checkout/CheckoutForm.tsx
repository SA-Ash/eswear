"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";
import type { Quote, Serviceability } from "@eswear/shared";
import InlineAuth from "@/components/auth/InlineAuth";
import { CouponForm, SummaryItems, SummaryTotals, TrustNotes } from "@/components/OrderSummary";
import { formatPrice } from "@/lib/catalog";
import { INDIAN_STATES, type PlaceAddress } from "@/lib/places";
import type { PaymentSession } from "@eswear/shared";
import Modal from "@/components/Modal";
import { errorMessage } from "@/lib/api/client";
import { cartApi, checkoutApi, shippingApi } from "@/lib/api/shop";
import { openRazorpay } from "@/lib/razorpay";
import { COD_FEE, EXPRESS_FEE, STANDARD_FEE, quoteToSummary, type Shipping, type Summary } from "@/lib/pricing";
import { COD_ENABLED, EXPRESS_DELIVERY_ENABLED, FREE_DELIVERY } from "@/lib/features";
import { clearCheckoutDraft, getCheckoutDraft, saveCheckoutDraft, useHydrated } from "@/lib/checkout-draft";
import {
  refreshAddresses,
  refreshCart,
  setSignedIn,
  useAddresses,
  useAddressesLoaded,
  useCart,
  useCoupon,
  useProfile,
  useSession,
  type Address,
} from "@/lib/store";
import { AddressSearch, LocateIcon, useCurrentLocation, type Detected } from "@/components/AddressSearch";
import ContactOtpField from "./ContactOtpField";
import { arrives, useToday } from "./delivery";

type AddrField = "name" | "pin" | "building" | "area" | "city" | "state";
type Addr = Record<AddrField, string>;
type PayMethod = "upi" | "card" | "netbanking" | "wallet" | "emi" | "cod" | "test";

// Development only: pay through the simulator instead of Razorpay (no money
// moves), even with real Razorpay keys set. The API refuses it in production.
const TEST_PAYMENTS = process.env.NODE_ENV === "development";

const PAY_METHODS: { id: PayMethod; title: string; detail: string; badges?: string[] }[] = [
  { id: "upi", title: "UPI", detail: "Google Pay, PhonePe, Paytm, BHIM or any UPI app", badges: ["GPay", "PhonePe", "Paytm"] },
  { id: "card", title: "Credit / debit card", detail: "All major cards accepted", badges: ["Visa", "Mastercard", "RuPay"] },
  { id: "netbanking", title: "Net banking", detail: "All major Indian banks", badges: ["SBI", "HDFC", "ICICI", "Axis"] },
  { id: "wallet", title: "Wallets", detail: "Paytm, Amazon Pay, Mobikwik" },
  { id: "emi", title: "EMI / Pay later", detail: "No-cost EMI on cards above ₹3,000 · Simpl, LazyPay" },
  // Cash on delivery: switched off for now (COD_ENABLED, lib/features.ts).
  ...(COD_ENABLED
    ? [{ id: "cod" as const, title: "Cash on delivery", detail: `₹${COD_FEE} COD handling fee · not available on Refill Plans` }]
    : []),
  ...(TEST_PAYMENTS
    ? [{ id: "test" as const, title: "Test payment", detail: "Development only · simulates success or failure, no money moves", badges: ["DEV"] }]
    : []),
];
// Refill boxes renew by card or UPI AutoPay, registered with the first payment.
const REFILL_METHODS: PayMethod[] = ["upi", "card", "test"];

const PAY_NOTES: Record<Exclude<PayMethod, "cod">, string> = {
  upi: "Pay with any UPI app or your UPI ID.",
  card: "Credit or debit card; save it for next time if you like.",
  netbanking: "Choose your bank on the next step.",
  wallet: "Choose your wallet on the next step.",
  emi: "Card EMI or pay later on the next step.",
  test: "Opens a test dialog instead of Razorpay: choose whether the payment succeeds or fails.",
};

const ADDRESS_TYPES = ["Home", "Work", "Other"] as const;

const digits = (s: string) => s.replace(/\D/g, "");
const isMobile = (s: string) => {
  const d = digits(s);
  return /^[6-9]\d{9}$/.test(d) || /^91[6-9]\d{9}$/.test(d);
};
const isPin = (s: string) => /^[1-9]\d{5}$/.test(s.trim());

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

const addrTypeOf = (label: string): (typeof ADDRESS_TYPES)[number] =>
  label === "Home" || label === "Work" ? label : label === "Office" ? "Work" : "Other";
const addrFromSaved = (a: Address): Addr => ({
  name: a.name,
  building: a.street,
  area: a.area,
  city: a.city,
  state: a.state,
  pin: a.pin,
});

// Waits until the session and saved addresses have loaded (and the browser
// draft can be read), so the form starts from real data instead of blanks.
export default function CheckoutForm() {
  const hydrated = useHydrated();
  const session = useSession();
  const addressesLoaded = useAddressesLoaded();
  const { items } = useCart();
  const signedInNow = session.status === "signedIn";
  // The address book loads at sign-in; if that didn't happen (or failed), load it now.
  useEffect(() => {
    if (signedInNow && !addressesLoaded) void refreshAddresses();
  }, [signedInNow, addressesLoaded]);
  const waiting =
    !hydrated || (session.status === "loading" && items.length > 0) || (session.status === "signedIn" && !addressesLoaded);
  if (waiting) return <div className="min-h-[60vh]" aria-busy="true" />;
  return <CheckoutFormInner />;
}

function CheckoutFormInner() {
  const router = useRouter();
  const profile = useProfile();
  const saved = useAddresses();
  const { items } = useCart();
  const coupon = useCoupon();
  const today = useToday();
  const session = useSession();
  const signedIn = session.status === "signedIn";

  // Start from: the draft from before a refresh → the default saved address → the profile.
  const [initial] = useState(() => {
    const draft = getCheckoutDraft();
    const fallback = saved.find((a) => a.isDefault) ?? saved[0];
    const draftSaved = draft?.savedId ? saved.find((a) => a.id === draft.savedId) : undefined;
    const picked = draft ? draftSaved : fallback;
    return {
      email: draft?.email || profile.email,
      phone: draft?.phone || profile.phone,
      addr: picked
        ? addrFromSaved(picked)
        : (draft?.addr ?? { name: `${profile.firstName} ${profile.lastName}`.trim(), pin: "", building: "", area: "", city: "", state: "" }),
      addrType: picked ? addrTypeOf(picked.label) : (draft?.addrType ?? "Home"),
      savedId: picked?.id ?? null,
      shipping: draft?.shipping ?? "standard",
      method: (draft?.method as PayMethod | undefined) ?? "upi",
    };
  });

  const [email, setEmail] = useState(initial.email);
  const [phone, setPhone] = useState(initial.phone);
  const [addr, setAddr] = useState<Addr>(initial.addr);
  const [addrType, setAddrType] = useState<(typeof ADDRESS_TYPES)[number]>(initial.addrType);
  const [autofilled, setAutofilled] = useState<AddrField[]>([]);
  const [detected, setDetected] = useState<Detected | null>(null);
  const [showSaved, setShowSaved] = useState(false);

  const [shippingChoice, setShipping] = useState<Shipping>(initial.shipping);
  const [method, setMethod] = useState<PayMethod>(initial.method);
  // A saved address picked as-is is sent by id; typing into the form clears it.
  const [savedId, setSavedId] = useState<string | null>(initial.savedId);

  // Keep the draft in step, so a refresh restores it.
  useEffect(() => {
    saveCheckoutDraft({ email, phone, addr, addrType, savedId, shipping: shippingChoice, method });
  }, [email, phone, addr, addrType, savedId, shippingChoice, method]);
  // An order waiting for payment: "Pay" again reopens it instead of creating another.
  // The unpaid order from a closed / failed Razorpay attempt, and the method it was placed with.
  const [pending, setPending] = useState<{ orderId: string; number: string; key: string; method: PayMethod } | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [devPayment, setDevPayment] = useState<{ orderId: string; razorpayOrderId: string } | null>(null);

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
  const refillMethodOk = !hasRefill || REFILL_METHODS.includes(method);

  // Delivery options for the PIN: dates, fees for this cart, COD availability.
  const pinValid = isPin(addr.pin);
  const [delivery, setDelivery] = useState<{ pin: string; result: Serviceability | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!signedIn || !pinValid) return;
    const pin = addr.pin.trim();
    let current = true;
    shippingApi
      .deliveryOptions(pin)
      .then((result) => current && setDelivery({ pin, result, error: null }))
      .catch((err: Error) => current && setDelivery({ pin, result: null, error: err.message }));
    return () => {
      current = false;
    };
  }, [signedIn, pinValid, addr.pin, items.length, coupon]);
  const options = delivery && delivery.pin === addr.pin.trim() ? delivery.result : null;
  const optionFor = (s: Shipping) => options?.options.find((o) => o.method === s);
  const expressOffered = EXPRESS_DELIVERY_ENABLED && (!options || !!optionFor("express"));
  const codOffered = !hasRefill && (options ? options.codAvailable : true);
  // Express falls back to Standard where it isn't offered.
  const shipping: Shipping = expressOffered ? shippingChoice : "standard";

  // Priced by the API exactly as it will be charged (delivery speed, COD fee).
  const { quote: cartQuote } = useCart();
  const [quote, setQuote] = useState<Quote | null>(null);
  useEffect(() => {
    if (!signedIn || !items.length) return;
    let current = true;
    cartApi
      .get({ delivery: shipping, paymentMethod: cod ? "cod" : "prepaid" })
      .then((c) => current && setQuote(c.quote))
      .catch(() => current && setQuote(null));
    return () => {
      current = false;
    };
    // Re-price when the options or the cart (its quote) change.
  }, [signedIn, shipping, cod, items.length, cartQuote, coupon]);
  const summary = quoteToSummary(quote ?? cartQuote);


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
    setAddrType(addrTypeOf(a.label));
    fillAddress({ name: a.name, building: a.street, area: a.area, city: a.city, state: a.state, pin: a.pin });
    setSavedId(a.id);
  }

  function setField(k: AddrField, v: string) {
    setSavedId(null);
    setAddr((cur) => ({ ...cur, [k]: v }));
    setAutofilled((cur) => cur.filter((f) => f !== k));
  }

  function resetDetected() {
    setDetected(null);
    setAddr((cur) => ({ ...cur, pin: "", building: "", area: "", city: "", state: "" }));
    setAutofilled([]);
  }

  // Validation (card, UPI and bank details are typed into Razorpay's window, not here)
  const errors: Partial<Record<string, string>> = {
    // Contact comes from the account; a missing mobile number must be verified
    // first (delivery needs it). A missing email is optional.
    email: undefined,
    phone: profile.phone
      ? undefined
      : !isMobile(phone)
        ? "Enter a 10-digit Indian mobile number"
        : "Verify your mobile number with the code to continue",
    name: !addr.name.trim() ? "Required" : undefined,
    pin: !pinValid
      ? "Enter a 6-digit PIN code"
      : options && !options.serviceable
        ? (options.message ?? "We don't deliver to this PIN yet")
        : undefined,
    building: !addr.building.trim() ? "Required: flat, house no. or building name" : undefined,
    area: !addr.area.trim() ? "Required" : undefined,
    city: !addr.city.trim() ? "Required" : undefined,
    state: !addr.state ? "Select a state" : undefined,
    cod:
      cod && hasRefill
        ? "Cash on delivery isn't available for Refill Plans"
        : !refillMethodOk
          ? "Refill Plans renew automatically: pay with UPI or a card"
          : cod && !codOffered
          ? "Cash on delivery isn't available for this PIN"
          : undefined,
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setPayError(null);
    const firstError = Object.keys(errors).find((k) => errors[k]);
    if (firstError) {
      document.querySelector(`[data-field="${firstError}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setProcessing(true);
    try {
      // Reopen the waiting order if there is one (failed / closed payment), else place a new one.
      // A different method (e.g. switching to COD) places a new order; the
      // unpaid one releases its stock when its hold expires.
      if (pending && pending.method === method) {
        const status = await checkoutApi.status(pending.orderId);
        if (status.payment) return await pay(pending.orderId, pending.number, status.payment);
        if (status.status !== "pending_payment" && status.status !== "expired" && status.status !== "cancelled") return finish(pending.orderId);
      }
      const key = crypto.randomUUID();
      const res = await checkoutApi.place(
        {
          ...(savedId
            ? { addressId: savedId }
            : {
                address: {
                  label: addrType === "Work" ? "work" : addrType === "Other" ? "other" : "home",
                  name: addr.name.trim(),
                  phone: profile.phone,
                  line1: addr.building.trim(),
                  line2: addr.area.trim(),
                  city: addr.city.trim(),
                  state: addr.state as never,
                  pin: addr.pin.trim(),
                },
                saveAddress: saved.length === 0,
              }),
          contact: { email: profile.email || undefined, phone: profile.phone },
          delivery: shipping,
          // A test payment is recorded as a card payment, paid by the simulator.
          paymentMethod: method === "test" ? "card" : method,
          ...(method === "test" ? { testPayment: true } : {}),
        },
        key,
      );
      if (!res.payment) return finish(res.orderId); // COD / store credit: confirmed already
      setPending({ orderId: res.orderId, number: res.number, key, method });
      await pay(res.orderId, res.number, res.payment);
    } catch (err) {
      setPayError(errorMessage(err));
      setProcessing(false);
      void refreshCart(); // prices or stock may have changed
    }
  }

  async function pay(orderId: string, number: string, session: PaymentSession) {
    if (session.provider === "mock") {
      // Development: no Razorpay account; simulate its webhook instead.
      setDevPayment({ orderId, razorpayOrderId: session.razorpayOrderId });
      return;
    }
    const { result, error } = await openRazorpay(session, number);
    if (result === "submitted") return waitForPayment(orderId);
    setProcessing(false);
    setPayError(error ?? "Payment wasn't completed. Your order is saved: press Pay to try again.");
  }

  async function simulate(outcome: "capture" | "fail") {
    if (!devPayment) return;
    const { orderId, razorpayOrderId } = devPayment;
    setDevPayment(null);
    await checkoutApi.simulate(razorpayOrderId, outcome, method === "test" ? "card" : method);
    await waitForPayment(orderId);
  }

  /** The webhook decides; poll until it has. */
  async function waitForPayment(orderId: string) {
    for (let i = 0; i < 40; i++) {
      const status = await checkoutApi.status(orderId);
      if (!["pending_payment", "expired"].includes(status.status)) return finish(orderId);
      if (status.paymentStatus === "failed") {
        setProcessing(false);
        setPayError(`${status.failureReason ?? "Payment failed"}. Press Pay to try again.`);
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    // Still confirming: the confirmation page keeps checking.
    finish(orderId);
  }

  function finish(orderId: string) {
    setPending(null);
    clearCheckoutDraft();
    void refreshCart();
    router.push(`/checkout/confirmation?order=${orderId}`);
  }


  if (session.status === "loading" && items.length > 0) {
    return <div className="min-h-[60vh]" aria-busy="true" />;
  }

  if (!signedIn && items.length > 0) {
    return (
      <div className="mx-auto grid max-w-[1440px] lg:grid-cols-[1.5fr_1fr]">
        <div className="px-6 pb-20 pt-12 md:px-14 lg:pr-12">
          <InlineAuth
            title="Log in to check out"
            subtitle="Your cart is saved. Log in or create an account to continue. You'll come straight back here."
            loginLabel="Log in & continue to checkout"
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
              {/* Filled from the account; a missing one is verified here with a code (saved to the account). */}
              <ContactOtpField
                kind="email"
                label={profile.email ? "Email" : "Email (optional)"}
                accountValue={profile.email}
                value={email}
                onChange={setEmail}
                onVerified={(me) => setSignedIn(me)}
                placeholder="you@example.com"
                error={errorFor("email")}
              />
              <ContactOtpField
                kind="phone"
                label="Mobile number"
                accountValue={profile.phone}
                value={phone}
                onChange={setPhone}
                onVerified={(me) => setSignedIn(me)}
                placeholder="98765 43210"
                error={errorFor("phone")}
              />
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
              {options && !options.serviceable && (
                <p className="text-xs text-accent">{options.message ?? "We don't deliver to this PIN yet"}</p>
              )}
              {delivery?.error && <p className="text-xs text-accent">{delivery.error}</p>}
              {(["standard", "express"] as const).filter((s) => s === "standard" || expressOffered).map((s) => {
                const option = optionFor(s);
                const fee = option
                  ? option.fee / 100
                  : FREE_DELIVERY || summary.freeDelivery
                    ? 0
                    : s === "express"
                      ? EXPRESS_FEE
                      : STANDARD_FEE;
                const eta = option?.etaLabel ?? (today ? arrives(today, s) : null);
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
                      {eta && <span className="text-ink/70"> · arrives {eta}</span>}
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
                const disabled = (m.id === "cod" && !codOffered) || (hasRefill && !REFILL_METHODS.includes(m.id));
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

                    {selected && m.id !== "cod" && (
                      <p className="border-t border-line px-4 pb-4 pt-3 text-[11px] text-ink/70">
                        {PAY_NOTES[m.id]}
                        {m.id !== "test" && " You'll complete it in Razorpay's secure window; SWEAR never sees your card or bank details."}
                        {hasRefill && " This also sets up AutoPay for your Refill boxes: each one is charged when it ships, and you can change or cancel any time."}
                      </p>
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
            {payError && (
              <p role="alert" className="mt-3 text-center text-xs text-accent">
                {payError}
              </p>
            )}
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

      <Modal
        open={!!devPayment}
        onClose={() => {
          setDevPayment(null);
          setProcessing(false);
          setPayError("Payment wasn't completed. Your order is saved: press Pay to try again.");
        }}
        title="Test payment"
        subtitle="Development mode: no Razorpay account is set up, so nothing is charged."
      >
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button type="button" onClick={() => void simulate("capture")} className="bg-ink py-3.5 text-white hover:bg-ink/85">
            Pay {formatPrice(summary.total)}
          </button>
          <button type="button" onClick={() => void simulate("fail")} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
            Decline payment
          </button>
        </div>
      </Modal>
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
