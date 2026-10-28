// Mock account data. Swap these exports for API calls once the backend is ready.

import { cartLineFor, getColor, getStyle } from "./catalog";
import type { BoxPair } from "./store";

// Fixed "today" for the demo so server and client render the same dates.
export const TODAY = "2026-10-20";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const parse = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toIso = (d: Date) => d.toISOString().slice(0, 10);

// "Nov 14"
export function formatDay(iso: string) {
  const d = parse(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

// "Nov 02, 2025"
export function formatDate(iso: string) {
  const d = parse(iso);
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, "0")}, ${d.getUTCFullYear()}`;
}

export function daysBetween(from: string, to: string) {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

export function addDays(iso: string, days: number) {
  const d = parse(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}

export function addMonths(iso: string, months: number) {
  const d = parse(iso);
  d.setUTCMonth(d.getUTCMonth() + months);
  return toIso(d);
}

/* ---------- Refill Plan ---------- */

// Cart-style lines for a Refill Plan box (every pair at the refill price).
export function boxLines(box: BoxPair[]) {
  return box.map((p) => ({ ...cartLineFor(p.slug, p.color, p.size, "refill"), qty: 1 }));
}


// "3 × Shielded Boxer Brief" + "Black, Graphite, Navy · 5" · M"
export function describeBox(box: BoxPair[]) {
  const styles = [...new Set(box.map((p) => getStyle(p.slug)!))];
  const uniq = (xs: string[]) => [...new Set(xs)].join(", ");
  return {
    title: styles.length === 1 ? `${box.length} × ${styles[0].name}` : `${box.length} pairs`,
    detail: [
      uniq(box.map((p) => getColor(p.color)!.name)),
      uniq(styles.map((s) => `${s.inseam}"`)),
      uniq(box.map((p) => p.size)),
    ].join(" · "),
  };
}

// Days before the ship date when the box can no longer be changed.
export const BOX_LOCK_DAYS = 3;

// Ship-now boxes arrive 3–5 days after shipping.
export const SHIP_NOW_ARRIVAL = { from: 3, to: 5 };

export const REFILL_FREQUENCIES = [2, 3, 4, 6];
