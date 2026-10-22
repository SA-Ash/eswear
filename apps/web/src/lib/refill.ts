"use client";

import { REFILL_ENABLED } from "@/lib/features";
import { useEffect } from "react";
import {
  briefSku,
  type ColorId as SharedColorId,
  type Inseam as SharedInseam,
  type PaymentSession,
  type RefillBoxView,
  type RefillPlanView,
  type Size as SharedSize,
} from "@eswear/shared";
import { api, toApiError } from "./api/client";
import { checkoutApi } from "./api/shop";
import { getStyle, getStyleByInseam, type ColorId, type Inseam, type Size } from "./catalog";
import { createStore } from "./local-store";
import { quoteToSummary, type Summary } from "./pricing";
import { openRazorpay } from "./razorpay";
import type { BoxPair } from "./store";

// The Refill Plan from the API (T15/T16). One in-memory copy shared by the
// account card, the plan page and the box editor; every change returns the
// whole plan, which replaces it.

const data = <T>(p: Promise<{ data: T }>) => p.then((r) => r.data);

export const refillApi = {
  get: () => data(api.get<RefillPlanView>("/me/refill")),
  nextBox: (pairs: string[]) => data(api.put<RefillPlanView>("/me/refill/next-box", { pairs })),
  frequency: (frequencyMonths: number) => data(api.patch<RefillPlanView>("/me/refill/frequency", { frequencyMonths })),
  skip: (boxId: string, reason: string) => data(api.post<RefillPlanView>(`/me/refill/boxes/${boxId}/skip`, { reason })),
  delay: (boxId: string, weeks: number) => data(api.post<RefillPlanView>(`/me/refill/boxes/${boxId}/delay`, { weeks })),
  undo: (boxId: string) => data(api.post<RefillPlanView>(`/me/refill/boxes/${boxId}/undo`)),
  pause: (months: number) => data(api.post<RefillPlanView>("/me/refill/pause", { months })),
  resume: () => data(api.post<RefillPlanView>("/me/refill/resume")),
  cancel: (reason: string, comment?: string) => data(api.post<{ cancelled: true }>("/me/refill/cancel", { reason, comment })),
  address: (addressId: string) => data(api.patch<RefillPlanView>("/me/refill/address", { addressId })),
  /** One Idempotency-Key per press. */
  shipNow: () =>
    data(api.post<RefillPlanView>("/me/refill/ship-now", undefined, { headers: { "Idempotency-Key": crypto.randomUUID() } })),
  /** Starts a ₹1 payment that registers the new card / UPI AutoPay. */
  paymentUpdate: () => data(api.patch<PaymentSession>("/me/refill/payment")),
};

export type RefillState =
  | { status: "loading" }
  | { status: "none" }
  | { status: "error"; message: string }
  | { status: "ready"; plan: RefillPlanView };

const planStore = createStore<RefillState>("eswear.refillPlan", { status: "loading" }, { persist: false });
let pending: Promise<void> | null = null;

/** (Re)loads the plan; `none` when the customer has never had one. */
export function loadRefillPlan(): Promise<void> {
  pending ??= refillApi
    .get()
    .then((plan) => planStore.set(() => ({ status: "ready", plan })))
    .catch((err) => {
      const e = toApiError(err);
      planStore.set((prev) =>
        e.code === "REFILL_PLAN_NOT_FOUND"
          ? { status: "none" }
          : prev.status === "ready"
            ? prev
            : { status: "error", message: e.message },
      );
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** The plan, loaded on first use (account pages are signed in). */
export function useRefillPlan(): RefillState {
  useEffect(() => {
    // Nothing to load while the Refill Plan is switched off (lib/features.ts).
    if (REFILL_ENABLED) void loadRefillPlan();
  }, []);
  return planStore.useValue();
}

/** The plan if something already loaded it (no fetch: safe for guests). */
export const useCachedRefillPlan = (): RefillState => planStore.useValue();

/** Runs a plan change; the returned plan replaces the cached one. Rejects with the API error. */
export async function changePlan(call: () => Promise<RefillPlanView>): Promise<RefillPlanView> {
  try {
    const plan = await call();
    planStore.set(() => ({ status: "ready", plan }));
    return plan;
  } catch (err) {
    const e = toApiError(err);
    // A lock or a shipment may have happened meanwhile: show the fresh state.
    void loadRefillPlan();
    throw e;
  }
}

export async function cancelPlan(reason: string, comment?: string): Promise<void> {
  await refillApi.cancel(reason, comment);
  await loadRefillPlan();
}

/* ---------- Shapes for the existing components ---------- */

/** API pairs → the editor's pairs (style by inseam). */
export function toBoxPairs(items: RefillPlanView["items"]): BoxPair[] {
  return items.map((p, i) => ({
    id: `p${i}`,
    slug: getStyleByInseam((p.inseam ?? 5) as Inseam).slug,
    color: p.color as ColorId,
    size: p.size as Size,
  }));
}

export function pairSku(p: BoxPair): string {
  const inseam = (getStyle(p.slug)?.inseam ?? 5) as SharedInseam;
  return briefSku(inseam, p.color as SharedColorId, p.size as SharedSize);
}

/** The next box's price at today's prices, as the summary panel's rows. */
export const boxSummary = (plan: RefillPlanView): Summary => quoteToSummary(plan.boxQuote);

/** A renewal being charged, packed or on its way (Ship now is refused meanwhile). */
export function boxInTransit(plan: RefillPlanView): RefillBoxView | undefined {
  return (
    plan.upcoming.find((b) => b.status === "charging") ??
    plan.past.find((b) => b.status === "charged" || b.status === "shipped")
  );
}

/** Skip reasons: label shown → API value. */
export const SKIP_REASON_OPTIONS = [
  { label: "I have enough pairs", value: "enough_pairs" },
  { label: "Travelling", value: "travelling" },
  { label: "Too expensive right now", value: "too_expensive" },
  { label: "Other", value: "other" },
] as const;

export const BOX_STATUS_LABEL: Record<RefillBoxView["status"], string> = {
  scheduled: "Scheduled",
  locked: "Packing soon",
  charging: "Charging",
  charged: "Packing",
  shipped: "On its way",
  delivered: "Delivered",
  skipped: "Skipped",
  failed: "Payment failed",
  cancelled: "Cancelled",
};

/* ---------- Updating the payment method ---------- */

/**
 * Opens Razorpay (or, with mock payments, returns the session so the page can
 * show its test dialog) for the ₹1 payment that registers a new card / UPI
 * AutoPay. Resolves once the plan shows the new method, or with a message.
 */
export async function startPaymentUpdate(): Promise<{ mock: PaymentSession } | { done: true } | { error: string }> {
  const session = await refillApi.paymentUpdate();
  if (session.provider === "mock") return { mock: session };
  const { result, error } = await openRazorpay(session, "", "Refill Plan · update payment method");
  if (result !== "submitted") return { error: error ?? "Payment method not changed." };
  return waitForMandate();
}

/** Dev only: pretend Razorpay captured / declined the ₹1 payment. */
export async function simulatePaymentUpdate(session: PaymentSession, outcome: "capture" | "fail") {
  await checkoutApi.simulate(session.razorpayOrderId, outcome, "card");
  if (outcome === "fail") return { error: "The test payment was declined. Your payment method wasn't changed." };
  return waitForMandate();
}

/**
 * The webhook switches the mandate. The plan view has no mandate id, so poll
 * until the shown method changes or a failed plan is active again; a same-card
 * re-registration just settles after a few polls.
 */
async function waitForMandate(): Promise<{ done: true } | { error: string }> {
  const before = planStore.get();
  const prev = before.status === "ready" ? before.plan : null;
  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    await loadRefillPlan();
    const now = planStore.get();
    if (now.status !== "ready") continue;
    const changed = now.plan.payment?.display !== prev?.payment?.display;
    const recovered = prev?.status === "payment_failed" && now.plan.status === "active";
    if (changed || recovered) return { done: true };
  }
  return prev?.status === "payment_failed"
    ? { error: "Still confirming your new payment method. Check back in a minute." }
    : { done: true };
}
