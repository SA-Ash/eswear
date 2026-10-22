/**
 * Money is always integer paise. Never use floats for amounts, and only
 * `formatINR` produces display strings.
 */
declare const PaiseBrand: unique symbol;
export type Paise = number & { readonly [PaiseBrand]: true };

/** Mark an integer as paise. Throws on non-integers so float math can't sneak in. */
export function paise(value: number): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`Paise must be a safe integer, got ${value}`);
  }
  return value as Paise;
}

/** ₹ amount (may have up to 2 decimals) → paise. `rupees(1499)` → 149900. */
export function rupees(value: number): Paise {
  return paise(Math.round(value * 100));
}

/**
 * Rounds to the nearest paise, halves away from zero (12.5 → 13, −12.5 → −13).
 * This is the single rounding rule for all money math.
 */
export function roundHalfAwayFromZero(value: number): number {
  const r = Math.round(Math.abs(value));
  return value < 0 ? -r : r;
}

/** `pct`% of an amount, rounded with `roundHalfAwayFromZero`. `percentOf(149900, 40)` → 59960. */
export function percentOf(amount: Paise, pct: number): Paise {
  // Integer math where possible to avoid binary float error (e.g. 0.15 * x).
  const scaled = amount * Math.round(pct * 1000);
  return paise(roundHalfAwayFromZero(scaled / 100000));
}

const inrWhole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const inrExact = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * "₹4,021" for whole rupees, "₹4,021.50" otherwise; negatives as "−₹675".
 * Uses Indian digit grouping (₹1,49,900).
 */
export function formatINR(amount: Paise): string {
  const sign = amount < 0 ? "−" : "";
  const abs = Math.abs(amount);
  const body = abs % 100 === 0 ? inrWhole.format(abs / 100) : inrExact.format(abs / 100);
  return `${sign}₹${body}`;
}
