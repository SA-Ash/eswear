"use client";

import { useSyncExternalStore } from "react";
import { createStore } from "./local-store";
import type { Shipping } from "./pricing";

// What's been entered at checkout, so a refresh doesn't lose it. Cleared once
// the order is placed and on sign-out (it holds an address and phone).
export type CheckoutDraft = {
  email: string;
  phone: string;
  addr: { name: string; pin: string; building: string; area: string; city: string; state: string };
  addrType: "Home" | "Work" | "Other";
  /** A saved address picked as-is. */
  savedId: string | null;
  shipping: Shipping;
  method: string;
};

const draftStore = createStore<CheckoutDraft | null>("eswear.checkoutDraft", null);

export const getCheckoutDraft = () => draftStore.get();
export const saveCheckoutDraft = (d: CheckoutDraft) => draftStore.set(() => d);
export const clearCheckoutDraft = () => draftStore.set(() => null);

/** False on the server and during hydration, so browser-only state can be read safely after. */
export function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}
