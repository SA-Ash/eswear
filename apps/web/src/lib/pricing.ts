// Order totals for the cart, checkout and confirmation pages. Every number
// comes from the API's quote (PricingService); this only reshapes it for the
// summary panel. All prices are INR and inclusive of GST.

import { PRICING_RULES, type Quote } from "@eswear/shared";

const rupees = (paise: number) => paise / 100;

export const FREE_DELIVERY_MIN = rupees(PRICING_RULES.freeDeliveryMinPaise);
export const STANDARD_FEE = rupees(PRICING_RULES.standardDeliveryPaise);
export const EXPRESS_FEE = rupees(PRICING_RULES.expressDeliveryPaise);
export const COD_FEE = rupees(PRICING_RULES.codFeePaise);

export type Shipping = "standard" | "express";

export type Summary = {
  mrpTotal: number;
  rows: { label: string; amount: number; tone?: "saving" }[];
  delivery: number;
  total: number;
  freeDelivery: boolean;
  // Rupees still needed for free standard delivery (0 when already free).
  toFreeDelivery: number;
};

export const EMPTY_SUMMARY: Summary = {
  mrpTotal: 0,
  rows: [{ label: "Subtotal (MRP)", amount: 0 }],
  delivery: 0,
  total: 0,
  freeDelivery: false,
  toFreeDelivery: FREE_DELIVERY_MIN,
};

/** Quote → the summary panel's rows (delivery is shown on its own line). */
export function quoteToSummary(quote: Quote | null | undefined): Summary {
  if (!quote) return EMPTY_SUMMARY;
  return {
    mrpTotal: rupees(quote.totals.mrp),
    rows: quote.rows
      .filter((r) => r.key !== "delivery")
      .map((r) => ({ label: r.label, amount: rupees(r.amount), tone: r.amount < 0 ? ("saving" as const) : undefined })),
    delivery: rupees(quote.totals.delivery),
    total: rupees(quote.totals.total),
    freeDelivery: quote.delivery.free,
    toFreeDelivery: rupees(quote.delivery.toFreeDelivery),
  };
}
