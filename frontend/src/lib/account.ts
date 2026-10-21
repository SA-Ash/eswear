// Mock account data. Swap these exports for API calls once the backend is ready.

import { WASH_BAG, cartLineFor, getColor, getStyle } from "./catalog";
import { summarize } from "./pricing";
import type { BoxPair, CartItem } from "./store";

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

export function boxSummary(box: BoxPair[]) {
  return summarize(boxLines(box));
}

// "3 × Shield Boxer Brief" + "Black, Graphite, Navy · 5" · M"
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

export const SKIP_REASONS = ["I have enough pairs", "Travelling", "Too expensive right now", "Other"];

export const REFILL_FREQUENCIES = [2, 3, 4, 6];

export const DRAWER = {
  pairsOwned: 9,
  savedOnPlan: 2250,
  worn: 3,
};

// Plan history for the Refill Plan page.
export const PLAN_SINCE = "Aug 2025";
export const PLAN_BOXES_DELIVERED = 4;

/* ---------- Orders ---------- */

export type OrderStatus = "in-transit" | "delivered" | "returned";

export type Order = {
  id: string;
  date: string;
  kind: "refill" | "one-time";
  summary: string;
  total: number;
  status: OrderStatus;
  shipTo: string;
  lines: (Omit<CartItem, "qty"> & { qty: number })[];
  tracking?: {
    carrier: string;
    number: string;
    steps: { label: string; date: string; done: boolean }[];
  };
};

const BOXER_3PACK_REFILL: Omit<CartItem, "qty"> = {
  ...cartLineFor("shield-boxer-brief", "black", "M", "refill", { refillPairs: 3 }),
  detail: 'Black, Graphite, Navy · 5" · M',
};

export const ORDERS: Order[] = [
  {
    id: "ES-21012",
    date: "2026-10-17",
    kind: "one-time",
    summary: '1 × Shield Long Brief · Black · 7" · M',
    total: 1499,
    status: "in-transit",
    shipTo: "Home · FNO 303, Fortune Greenview Apartments, Hyderabad",
    lines: [
      { ...cartLineFor("shield-long-brief", "black", "M", "single"), qty: 1 },
    ],
    tracking: {
      carrier: "UPS",
      number: "1Z 84E 2W0 03 4471 2081",
      steps: [
        { label: "Ordered", date: "Oct 17", done: true },
        { label: "Shipped", date: "Oct 18", done: true },
        { label: "Out for delivery", date: "Today", done: true },
        { label: "Delivered", date: "Est. Oct 21", done: false },
      ],
    },
  },
  {
    id: "ES-20418",
    date: "2026-07-14",
    kind: "refill",
    summary: "Refill box · 3 × Shield Boxer Brief",
    total: 3822,
    status: "delivered",
    shipTo: "Office · Floor 6, Cyber Towers, Madhapur, Hyderabad",
    lines: [{ ...BOXER_3PACK_REFILL, qty: 1 }],
  },
  {
    id: "ES-19377",
    date: "2026-05-02",
    kind: "one-time",
    summary: '1 × Shield Trunk · Navy · 3"',
    total: 1499,
    status: "returned",
    shipTo: "Home · FNO 303, Fortune Greenview Apartments, Hyderabad",
    lines: [
      { ...cartLineFor("shield-trunk", "navy", "M", "single"), qty: 1 },
    ],
  },
  {
    id: "ES-18802",
    date: "2026-03-14",
    kind: "refill",
    summary: "Refill box · 3 × Shield Boxer Brief",
    total: 3822,
    status: "delivered",
    shipTo: "Office · Floor 6, Cyber Towers, Madhapur, Hyderabad",
    lines: [{ ...BOXER_3PACK_REFILL, qty: 1 }],
  },
  {
    id: "ES-16110",
    date: "2025-11-02",
    kind: "one-time",
    summary: "3 × Shield Boxer Brief, Wash bag",
    total: 4246,
    status: "delivered",
    shipTo: "Home · FNO 303, Fortune Greenview Apartments, Hyderabad",
    lines: [
      { ...cartLineFor("shield-boxer-brief", "black", "M", "3-pack"), detail: 'Black, Graphite, Navy · 5" · M', qty: 1 },
      { ...WASH_BAG, qty: 1 },
    ],
  },
  {
    id: "ES-14257",
    date: "2025-08-21",
    kind: "one-time",
    summary: '1 × Shield Boxer Brief · Black · 5"',
    total: 1499,
    status: "delivered",
    shipTo: "Home · FNO 303, Fortune Greenview Apartments, Hyderabad",
    lines: [
      { ...cartLineFor("shield-boxer-brief", "black", "M", "single"), qty: 1 },
    ],
  },
];

/* ---------- Exposure tips ---------- */

export type TipCategory = "work" | "move" | "night";

export const TIP_CATEGORIES: { id: TipCategory; label: string }[] = [
  { id: "work", label: "At work" },
  { id: "night", label: "At night" },
  { id: "move", label: "On the move" },
];

export type Tip = { id: string; category: TipCategory; title: string; body: string };

export const TIPS: Tip[] = [
  {
    id: "speaker",
    category: "work",
    title: "Speaker or earbuds for long calls",
    body: "A few centimetres of distance cuts exposure sharply.",
  },
  {
    id: "one-bar",
    category: "move",
    title: "One bar means more output",
    body: "Phones transmit harder on weak signal. Wait for better reception for big downloads.",
  },
  {
    id: "airplane",
    category: "night",
    title: "Airplane mode overnight",
    body: "Or charge the phone away from the nightstand.",
  },
  {
    id: "desk",
    category: "work",
    title: "Desk, not pocket",
    body: "When you sit for long stretches, put the phone on the desk.",
  },
  {
    id: "radios",
    category: "move",
    title: "Turn off unused radios",
    body: "Disable Bluetooth and Wi-Fi scanning when you are not using them.",
  },
  {
    id: "router",
    category: "night",
    title: "Router out of the bedroom",
    body: "Place your Wi-Fi router in a hallway or living room.",
  },
];

export const FEATURED_ARTICLE = {
  title: "Why distance is the simplest shield",
  readTime: "4 min read",
  intro:
    "RF intensity drops sharply with every centimetre between you and the transmitter. Here's how to use that during a normal workday.",
  body: [
    "Radio-frequency energy spreads out as it travels, so its intensity falls off quickly with distance. Doubling the gap between your body and the phone cuts the energy reaching you to roughly a quarter.",
    "That's why the habits that matter most are the boring ones: a speaker or earbuds for long calls, the phone on the desk instead of in your pocket while you sit, and the charger on the dresser rather than the nightstand.",
    "Your briefs cover the hours when the phone has to be in your pocket. Distance covers the rest.",
  ],
};

/* ---------- Store credit ---------- */

export const STORE_CREDIT = 500;
