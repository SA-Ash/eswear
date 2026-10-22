import type { OrderDetail, OrderStatus } from "@eswear/shared";
import type { ColorId, Size } from "./catalog";
import type { Summary } from "./pricing";
import type { CartItem } from "./store";

const rupees = (p: number) => p / 100;

/** Order lines in the cart-line shape the summary components render. */
export function orderItems(order: OrderDetail): CartItem[] {
  return order.items.map((l) => {
    const first = l.picks[0];
    return {
      id: l.lineId,
      title: l.title,
      detail: l.detail,
      qty: l.qty,
      unitPrice: rupees(l.total / l.qty),
      mrp: rupees(l.mrp / l.qty),
      saleOff: rupees(l.saleOff / l.qty),
      planOff: rupees(l.planOff / l.qty),
      discount: l.purchaseType === "refill" ? "refill" : l.purchaseType === "pack3" ? "3-pack" : undefined,
      variant: first && l.slug !== "wash-bag" ? { slug: l.slug, color: first.color as ColorId, size: first.size as Size } : undefined,
      href: l.slug !== "wash-bag" && first ? `/products/${l.slug}?color=${first.color}` : undefined,
      purchaseType: l.purchaseType,
      picks: l.picks.map((p) => p.sku),
    };
  });
}

/** The order's totals as the summary panel's rows (amounts as charged). */
export function orderSummary(order: OrderDetail): Summary {
  const t = order.totals;
  const rows: Summary["rows"] = [{ label: "Subtotal (MRP)", amount: rupees(t.mrp) }];
  if (t.saleOff) rows.push({ label: "Sale discount", amount: -rupees(t.saleOff), tone: "saving" });
  if (t.planOff) rows.push({ label: "3-pack / Refill extra", amount: -rupees(t.planOff), tone: "saving" });
  if (t.couponOff) rows.push({ label: `Coupon ${order.coupon?.code ?? ""}`.trim(), amount: -rupees(t.couponOff), tone: "saving" });
  if (t.codFee) rows.push({ label: "Cash on delivery fee", amount: rupees(t.codFee) });
  if (t.storeCredit) rows.push({ label: "Store credit", amount: -rupees(t.storeCredit), tone: "saving" });
  return {
    mrpTotal: rupees(t.mrp),
    rows,
    delivery: rupees(t.delivery),
    total: rupees(t.total),
    freeDelivery: t.delivery === 0,
    toFreeDelivery: 0,
  };
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: "Awaiting payment",
  paid: "Confirmed",
  processing: "Packing",
  shipped: "In transit",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
  expired: "Payment not completed",
  returned: "Returned",
  partially_returned: "Partly returned",
};

/** "Oct 22, 2026". */
export const orderDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric", timeZone: "Asia/Kolkata" }) : "";
