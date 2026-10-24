import {
  formatINR,
  paise,
  PRICING_RULES,
  type DeliveryMethod,
  type PaymentMethod,
  type PurchaseType,
  type Quote,
  type QuoteLine,
} from "@eswear/shared";
import { type GstRule, gstRate, splitInclusive } from "./gst";

// Pure pricing math (no I/O) so every worked example in docs/decisions.md is a
// unit test. PricingService loads the data and calls these.

/** `numerator / divisor` paise, rounded to whole rupees, half up (decisions.md §1.1). */
export function roundRupees(numerator: number, divisor = 1): number {
  return Math.round(numerator / divisor / 100) * 100;
}

export interface PickInfo {
  sku: string;
  productId: string;
  name: string;
  kind: "brief" | "accessory";
  hsn: string;
  mrpPaise: number;
  color: string;
  colorName: string;
  size: string;
  inseam: number | null;
}

export interface LineToPrice {
  id?: string;
  purchaseType: PurchaseType;
  qty: number;
  slug: string;
  picks: PickInfo[];
  /** Active sale % for the line's product (0 if none). */
  salePercent: number;
  /** Fixed sale amount off per pair (overrides the % for the price; the % stays for labels). */
  saleAmountPaise?: number;
}

export const planPercentFor = (t: PurchaseType) =>
  t === "pack3" ? PRICING_RULES.pack3Percent : t === "refill" ? PRICING_RULES.refillPercent : 0;

/** Sale per pair (rounded per pair), then the plan discount on the unit (rounded per unit). Coupon/GST come later. */
export function priceLine(line: LineToPrice): Omit<QuoteLine, "couponOff" | "total" | "gst"> {
  const salePct = line.salePercent;
  const planPct = planPercentFor(line.purchaseType);
  const unitMrp = line.picks.reduce((n, p) => n + p.mrpPaise, 0);
  const amountOff = line.saleAmountPaise ?? 0;
  const unitSale = line.picks.reduce(
    (n, p) =>
      n +
      (amountOff
        ? Math.max(0, p.mrpPaise - amountOff)
        : salePct
          ? roundRupees(p.mrpPaise * (100 - salePct), 100)
          : p.mrpPaise),
    0,
  );
  const unitPrice = planPct ? roundRupees(unitSale * (100 - planPct), 100) : unitSale;
  const first = line.picks[0]!;
  const pairs = line.picks.length;
  return {
    id: line.id ?? null,
    purchaseType: line.purchaseType,
    qty: line.qty,
    pairs,
    title: pairs === 3 ? `${first.name} · 3-pack` : first.name,
    detail: detailFor(line.picks),
    productId: first.productId,
    slug: line.slug,
    picks: line.picks.map((p) => ({
      sku: p.sku,
      color: p.color,
      colorName: p.colorName,
      size: p.size,
      inseam: p.inseam,
    })),
    unit: { mrp: unitMrp, saleOff: unitMrp - unitSale, planOff: unitSale - unitPrice, price: unitPrice },
    mrp: unitMrp * line.qty,
    saleOff: (unitMrp - unitSale) * line.qty,
    planOff: (unitSale - unitPrice) * line.qty,
    itemsTotal: unitPrice * line.qty,
    salePercent: salePct,
    planPercent: planPct,
    badge: badgeFor(salePct, line.purchaseType, planPct),
  };
}

function detailFor(picks: PickInfo[]): string {
  const first = picks[0]!;
  if (first.kind === "accessory") return "";
  const colors = [...new Set(picks.map((p) => p.colorName))].join(", ");
  const sizes = [...new Set(picks.map((p) => p.size))].join(", ");
  return `${colors} · ${first.inseam}" · ${sizes}`;
}

function badgeFor(salePct: number, type: PurchaseType, planPct: number): string | null {
  const plan = planPct ? `${planPct}% ${type === "refill" ? "REFILL" : "3-PACK"}` : "";
  if (salePct) return plan ? `${salePct}% OFF + ${plan}` : `${salePct}% OFF`;
  return plan || null;
}

/** Splits `amount` across `weights` in proportion; shares are whole rupees where possible and always add up exactly. */
export function allocate(amount: number, weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  if (amount === 0 || total === 0) return weights.map(() => 0);
  const exact = weights.map((w) => (amount * w) / total);
  // Largest remainder in whole rupees, then the leftover paise on the biggest line.
  const shares = exact.map((x) => Math.floor(x / 100) * 100);
  let rest = amount - shares.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - shares[i]!, i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest < 100) break;
    shares[i]! += 100;
    rest -= 100;
  }
  if (rest) shares[weights.indexOf(Math.max(...weights))]! += rest;
  return shares;
}

export interface FinishInput {
  lines: (ReturnType<typeof priceLine> & { hsn: string })[];
  coupon: { code: string; label: string; discountPaise: number; excludesRefill: boolean } | null;
  couponError: { code: string; message: string } | null;
  delivery: DeliveryMethod;
  paymentMethod: PaymentMethod;
  storeCreditBalance: number;
  useStoreCredit: boolean;
  gstRules: Record<string, GstRule>;
  /** Launch switches (env FREE_DELIVERY / COD_ENABLED); omitted = the fee rules apply and COD is offered. */
  rules?: { freeDelivery: boolean; codEnabled: boolean };
}

/** Coupon shares, delivery, COD fee, store credit, GST and the summary rows. */
export function finishQuote(input: FinishInput): Quote {
  const { lines } = input;
  const eligible = lines.map((l) =>
    input.coupon?.excludesRefill && l.purchaseType === "refill" ? 0 : l.itemsTotal,
  );
  const couponOff = input.coupon?.discountPaise ?? 0;
  const shares = allocate(couponOff, eligible);

  const sum = (f: (l: (typeof lines)[number]) => number) => lines.reduce((n, l) => n + f(l), 0);
  const mrp = sum((l) => l.mrp);
  const saleOff = sum((l) => l.saleOff);
  const refillOff = sum((l) => (l.purchaseType === "refill" ? l.planOff : 0));
  const pack3Off = sum((l) => (l.purchaseType === "pack3" ? l.planOff : 0));
  const itemsTotal = sum((l) => l.itemsTotal);
  const payable = itemsTotal - couponOff;

  const free = input.rules?.freeDelivery || payable >= PRICING_RULES.freeDeliveryMinPaise;
  const delivery =
    lines.length === 0
      ? 0
      : input.delivery === "express" && !input.rules?.freeDelivery
        ? PRICING_RULES.expressDeliveryPaise
        : free
          ? 0
          : PRICING_RULES.standardDeliveryPaise;
  const codAllowed = (input.rules?.codEnabled ?? true) && !lines.some((l) => l.purchaseType === "refill");
  const codFee = input.paymentMethod === "cod" && lines.length ? PRICING_RULES.codFeePaise : 0;
  const gross = payable + delivery + codFee;
  const storeCredit = input.useStoreCredit ? Math.min(input.storeCreditBalance, gross) : 0;

  const quoteLines: QuoteLine[] = lines.map((l, i) => {
    const total = l.itemsTotal - shares[i]!;
    const pieces = l.pairs * l.qty;
    const ratePercent = gstRate(input.gstRules, l.hsn, Math.floor(total / pieces));
    const { hsn: _hsn, ...rest } = l;
    return {
      ...rest,
      couponOff: shares[i]!,
      total,
      gst: { hsn: l.hsn, ratePercent, ...splitInclusive(total, ratePercent) },
    };
  });
  // Delivery and COD fees follow the main supply's rate (assumption; confirm with the CA).
  const feeRate = quoteLines.length ? Math.max(...quoteLines.map((l) => l.gst.ratePercent)) : 18;
  const fees = splitInclusive(delivery + codFee, feeRate);
  const gst = {
    taxable: quoteLines.reduce((n, l) => n + l.gst.taxable, 0) + fees.taxable,
    tax: quoteLines.reduce((n, l) => n + l.gst.tax, 0) + fees.tax,
  };

  const salePcts = [...new Set(lines.filter((l) => l.saleOff).map((l) => l.salePercent))];
  const row = (key: Quote["rows"][number]["key"], label: string, amount: number) => ({
    key,
    label,
    amount,
    formatted: formatINR(paise(amount)),
  });
  const rows: Quote["rows"] = [row("mrp", "Subtotal (MRP)", mrp)];
  if (saleOff)
    rows.push(
      row("sale", salePcts.length === 1 ? `Sale discount · ${salePcts[0]}% off` : "Sale discount", -saleOff),
    );
  if (refillOff) rows.push(row("refill", `Refill Plan · extra ${PRICING_RULES.refillPercent}%`, -refillOff));
  if (pack3Off) rows.push(row("pack3", `3-pack · extra ${PRICING_RULES.pack3Percent}%`, -pack3Off));
  if (couponOff) rows.push(row("coupon", `Coupon ${input.coupon!.code}`, -couponOff));
  if (lines.length)
    rows.push(
      row("delivery", input.delivery === "express" ? "Express delivery" : "Standard delivery", delivery),
    );
  if (codFee) rows.push(row("cod", "Cash on delivery fee", codFee));
  if (storeCredit) rows.push(row("store_credit", "Store credit", -storeCredit));

  const youSave = saleOff + refillOff + pack3Off + couponOff;
  return {
    lines: quoteLines,
    rows,
    totals: {
      mrp,
      saleOff,
      refillOff,
      pack3Off,
      itemsTotal,
      couponOff,
      delivery,
      codFee,
      storeCredit,
      total: gross - storeCredit,
      youSave,
      youSavePercent: mrp ? Math.round((youSave * 100) / mrp) : 0,
      gst,
    },
    coupon: input.coupon ? { code: input.coupon.code, label: input.coupon.label, discount: couponOff } : null,
    couponError: input.couponError,
    delivery: {
      method: input.delivery,
      fee: delivery,
      free: input.delivery === "standard" && free,
      toFreeDelivery: Math.max(0, PRICING_RULES.freeDeliveryMinPaise - payable),
    },
    paymentMethod: input.paymentMethod,
    codAllowed,
    storeCreditBalance: input.storeCreditBalance,
  };
}
