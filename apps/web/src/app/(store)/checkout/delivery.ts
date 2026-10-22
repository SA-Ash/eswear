"use client";

import { useSyncExternalStore } from "react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const todayKey = () => new Date().toDateString();

// Today's date on the client only (null during prerender), so delivery
// estimates never mismatch between the static HTML and the browser.
export function useToday() {
  const key = useSyncExternalStore(
    () => () => {},
    todayKey,
    () => null,
  );
  return key ? new Date(key) : null;
}

export function addDays(d: Date, days: number) {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}

export function addMonths(d: Date, months: number) {
  const out = new Date(d);
  out.setMonth(out.getMonth() + months);
  return out;
}

// "Oct 25"
export const day = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;

// "Feb 21, 2027"
export const longDay = (d: Date) => `${day(d)}, ${d.getFullYear()}`;

export const DELIVERY = {
  standard: { label: "Standard", from: 4, to: 6 },
  express: { label: "Express", from: 2, to: 2 },
} as const;

export function arrives(today: Date, shipping: keyof typeof DELIVERY) {
  const { from, to } = DELIVERY[shipping];
  return from === to ? day(addDays(today, from)) : `${day(addDays(today, from))} – ${day(addDays(today, to))}`;
}
