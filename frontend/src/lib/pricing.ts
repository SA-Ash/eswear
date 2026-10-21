// Order totals shared by the cart, checkout and confirmation pages.
// All prices are INR and inclusive of GST.

import { PACK_DISCOUNT, SALE, type CartLine } from "./catalog";

export const FREE_DELIVERY_MIN = 999;
export const STANDARD_FEE = 79;
export const EXPRESS_FEE = 99;
export const COD_FEE = 49;

export const COUPONS: Record<string, { rate: number; label: string }> = {
  SHIELD10: { rate: 0.1, label: "10% off" },
};

export type Shipping = "standard" | "express";

type Line = CartLine & { qty: number };

export type Summary = {
  mrpTotal: number;
  rows: { label: string; amount: number; tone?: "saving" }[];
  delivery: number;
  total: number;
  freeDelivery: boolean;
  // Rupees still needed for free standard delivery (0 when already free).
  toFreeDelivery: number;
};

export function normalizeCoupon(code: string) {
  const c = code.trim().toUpperCase();
  return COUPONS[c] ? c : null;
}

export function summarize(
  items: Line[],
  { coupon = null, shipping = "standard", cod = false }: { coupon?: string | null; shipping?: Shipping; cod?: boolean } = {},
): Summary {
  const mrpTotal = items.reduce((n, i) => n + (i.mrp ?? i.unitPrice) * i.qty, 0);
  const saleOff = items.reduce((n, i) => n + (i.saleOff ?? 0) * i.qty, 0);
  const planOff = (kind: "refill" | "3-pack") =>
    items.filter((i) => i.discount === kind).reduce((n, i) => n + (i.planOff ?? 0) * i.qty, 0);
  const itemsTotal = items.reduce((n, i) => n + i.unitPrice * i.qty, 0);
  const couponOff = coupon && COUPONS[coupon] ? Math.round(itemsTotal * COUPONS[coupon].rate) : 0;
  const payable = itemsTotal - couponOff;

  const freeDelivery = payable >= FREE_DELIVERY_MIN;
  const delivery = items.length === 0 ? 0 : shipping === "express" ? EXPRESS_FEE : freeDelivery ? 0 : STANDARD_FEE;
  const codFee = cod ? COD_FEE : 0;

  const rows: Summary["rows"] = [{ label: "Subtotal (MRP)", amount: mrpTotal }];
  const refill = planOff("refill");
  const pack = planOff("3-pack");
  if (saleOff) rows.push({ label: `Sale discount · ${SALE.percent}% off`, amount: -saleOff, tone: "saving" });
  if (refill) rows.push({ label: `Refill Plan · extra ${PACK_DISCOUNT.refill * 100}%`, amount: -refill, tone: "saving" });
  if (pack) rows.push({ label: `3-pack · extra ${PACK_DISCOUNT["3-pack"] * 100}%`, amount: -pack, tone: "saving" });
  if (couponOff) rows.push({ label: `Coupon ${coupon}`, amount: -couponOff, tone: "saving" });
  if (codFee) rows.push({ label: "Cash on delivery fee", amount: codFee });

  return {
    mrpTotal,
    rows,
    delivery,
    total: payable + delivery + codFee,
    freeDelivery,
    toFreeDelivery: Math.max(0, FREE_DELIVERY_MIN - payable),
  };
}
