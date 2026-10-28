import type { PurchaseType } from "@eswear/shared";
import { DEFAULT_GST_RULES } from "./gst";
import {
  allocate,
  finishQuote,
  type FinishInput,
  type PickInfo,
  priceLine,
  roundRupees,
} from "./pricing.engine";

// Golden tests: the worked examples in docs/decisions.md §1.3, in paise.

const brief = (color: string, colorName: string, size = "M"): PickInfo => ({
  sku: `SBB-5-${color.slice(0, 3).toUpperCase()}-${size}`,
  productId: "boxer",
  name: "Shielded Boxer Brief",
  kind: "brief",
  hsn: "6107",
  mrpPaise: 149_900,
  color,
  colorName,
  size,
  inseam: 5,
});
const BLACK = brief("black", "Black");
const WASH_BAG: PickInfo = {
  sku: "ACC-0-WASHBAG-OS",
  productId: "bag",
  name: "Wash bag",
  kind: "accessory",
  hsn: "6307",
  mrpPaise: 19_900,
  color: "white",
  colorName: "White",
  size: "OS",
  inseam: null,
};

const line = (purchaseType: PurchaseType, picks: PickInfo[], qty = 1, salePercent = 40) => ({
  ...priceLine({
    purchaseType,
    picks,
    qty,
    slug: "s",
    salePercent: picks[0]!.kind === "accessory" ? 0 : salePercent,
  }),
  hsn: picks[0]!.hsn,
});

function quote(lines: ReturnType<typeof line>[], extra: Partial<FinishInput> = {}) {
  return finishQuote({
    lines,
    coupon: null,
    couponError: null,
    delivery: "standard",
    paymentMethod: "prepaid",
    storeCreditBalance: 0,
    useStoreCredit: false,
    gstRules: DEFAULT_GST_RULES,
    ...extra,
  });
}

const rupees = (paise: number) => paise / 100;
/** The cart on the screens: Refill 3-pack box + wash bag. */
const cartD = () => [
  line("refill", [BLACK, brief("graphite", "Graphite"), brief("navy", "Navy")]),
  line("single", [WASH_BAG]),
];
const percentCoupon = (code: string, base: number, pct = 10) => ({
  code,
  label: `${pct}% off`,
  discountPaise: roundRupees(base * pct, 100),
  excludesRefill: false,
});

describe("pricing golden examples (decisions.md §1.3)", () => {
  it("A: 1 × Shielded Boxer Brief, one-time → ₹899 + ₹79 delivery = ₹978", () => {
    const q = quote([line("single", [BLACK])]);
    expect(q.lines[0]!.unit).toEqual({ mrp: 149_900, saleOff: 60_000, planOff: 0, price: 89_900 });
    expect(q.lines[0]!.badge).toBe("40% OFF");
    expect(rupees(q.totals.delivery)).toBe(79);
    expect(rupees(q.totals.total)).toBe(978);
    expect(rupees(q.delivery.toFreeDelivery)).toBe(100);
  });

  it("B: 1 × 3-pack, one-time → 3 × 899 − 10% = ₹2,427, free delivery", () => {
    const q = quote([line("pack3", [BLACK, brief("graphite", "Graphite"), brief("navy", "Navy")])]);
    expect(q.lines[0]).toMatchObject({
      title: "Shielded Boxer Brief · 3-pack",
      detail: 'Black, Graphite, Navy · 5" · M',
      badge: "40% OFF + 10% 3-PACK",
    });
    expect(rupees(q.lines[0]!.unit.price)).toBe(2427);
    expect(q.totals.delivery).toBe(0);
    expect(rupees(q.totals.total)).toBe(2427);
  });

  it("C: 1 pair on Refill → 899 − 15% = ₹764 + ₹79 = ₹843", () => {
    const q = quote([line("refill", [BLACK])]);
    expect(rupees(q.lines[0]!.unit.price)).toBe(764);
    expect(q.lines[0]!.badge).toBe("40% OFF + 15% REFILL");
    expect(rupees(q.totals.total)).toBe(843);
    expect(q.codAllowed).toBe(false);
  });

  it("D: Refill 3-pack box + wash bag → MRP ₹4,696, sale −₹1,800, Refill −₹405 → ₹2,491", () => {
    const q = quote(cartD());
    expect(rupees(q.lines[0]!.unit.price)).toBe(2292);
    expect(rupees(q.totals.mrp)).toBe(4696);
    expect(rupees(q.totals.saleOff)).toBe(1800);
    expect(rupees(q.totals.refillOff)).toBe(405);
    expect(rupees(q.totals.total)).toBe(2491);
    expect(q.rows.map((r) => [r.label, r.formatted])).toEqual([
      ["Subtotal (MRP)", "₹4,696"],
      ["Sale discount · 40% off", "−₹1,800"],
      ["Refill Plan · extra 15%", "−₹405"],
      ["Standard delivery", "₹0"],
    ]);
  });

  it("E: D + SHIELD10 → 10% of ₹2,491 = ₹249 → ₹2,242", () => {
    const lines = cartD();
    const items = lines.reduce((n, l) => n + l.itemsTotal, 0);
    const q = quote(lines, { coupon: percentCoupon("SHIELD10", items) });
    expect(rupees(q.totals.couponOff)).toBe(249);
    expect(rupees(q.totals.total)).toBe(2242);
    // The coupon is split across lines and adds up exactly.
    expect(q.lines.reduce((n, l) => n + l.couponOff, 0)).toBe(q.totals.couponOff);
    expect(q.lines.reduce((n, l) => n + l.total, 0)).toBe(q.totals.total);
  });

  it("F: B + Express + COD → 2,427 + 99 + 49 = ₹2,575", () => {
    const q = quote([line("pack3", [BLACK, BLACK, BLACK])], { delivery: "express", paymentMethod: "cod" });
    expect(rupees(q.totals.total)).toBe(2575);
    expect(q.rows.slice(-2).map((r) => r.label)).toEqual(["Express delivery", "Cash on delivery fee"]);
  });

  it("G: COD with a Refill item is not offered (the service rejects the request)", () => {
    expect(quote([line("refill", [BLACK])]).codAllowed).toBe(false);
    expect(quote([line("single", [BLACK])]).codAllowed).toBe(true);
  });
});

describe("pricing invariants", () => {
  it("free delivery is decided after the coupon", () => {
    const one = line("single", [BLACK], 2); // ₹1,798
    expect(quote([one]).totals.delivery).toBe(0);
    const big = { code: "BIG", label: "₹900 off", discountPaise: 90_000, excludesRefill: false };
    expect(rupees(quote([one], { coupon: big }).totals.delivery)).toBe(79); // ₹898 payable
  });

  it("store credit is applied last, up to the total", () => {
    const q = quote([line("single", [BLACK])], { storeCreditBalance: 50_000, useStoreCredit: true });
    expect(rupees(q.totals.storeCredit)).toBe(500);
    expect(rupees(q.totals.total)).toBe(478);
    const all = quote([line("single", [BLACK])], { storeCreditBalance: 500_000, useStoreCredit: true });
    expect(all.totals.total).toBe(0);
    expect(rupees(all.totals.storeCredit)).toBe(978);
    // Store credit is a payment, not a discount: GST is unchanged.
    expect(all.totals.gst).toEqual(quote([line("single", [BLACK])]).totals.gst);
  });

  it("GST is carved out per line and adds up to the price", () => {
    const q = quote(cartD(), { delivery: "express" });
    for (const l of q.lines) expect(l.gst.taxable + l.gst.tax).toBe(l.total);
    expect(q.lines.map((l) => l.gst.ratePercent)).toEqual([5, 5]);
    expect(q.totals.gst.taxable + q.totals.gst.tax).toBe(q.totals.total);
  });

  it("coupons that exclude Refill only discount the other lines", () => {
    const lines = cartD();
    const q = quote(lines, {
      coupon: { code: "NOREFILL", label: "", discountPaise: 2_000, excludesRefill: true },
    });
    expect(q.lines.map((l) => l.couponOff)).toEqual([0, 2_000]);
  });

  it("allocate splits exactly, in whole rupees where it can", () => {
    expect(allocate(24_900, [229_200, 19_900])).toEqual([22_900, 2_000]);
    expect(allocate(1_000, [1, 1, 1])).toEqual([400, 300, 300]);
    expect(allocate(1_050, [3, 1])).toEqual([850, 200]);
    for (const amount of [100, 4_900, 33_300, 99_999]) {
      expect(allocate(amount, [100, 200, 300, 400]).reduce((a, b) => a + b, 0)).toBe(amount);
    }
  });

  it("rounds to whole rupees, half up", () => {
    expect(roundRupees(89_940)).toBe(89_900);
    expect(roundRupees(229_245)).toBe(229_200);
    expect(roundRupees(76_450)).toBe(76_500);
    expect(roundRupees(242_730)).toBe(242_700);
  });
});
