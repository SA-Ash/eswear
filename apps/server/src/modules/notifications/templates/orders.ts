import { emailLayout, escapeHtml } from "./layout";
import type { NotificationTemplate } from "./template.types";

/** Data every order message gets (built by OrderNotifier). */
export interface OrderMessageData {
  firstName: string;
  orderNumber: string;
  /** "Shielded Boxer Brief · 3-pack + 1 more". */
  itemsSummary: string;
  /** "₹2,491". */
  total: string;
  /** "Oct 27 – Oct 29". */
  etaLabel: string | null;
  courier: string | null;
  trackingUrl: string | null;
  orderUrl: string;
}

/** Order cancelled: `refund` is what goes back to the customer ("₹899"), null when nothing was paid (COD). */
export interface OrderCancelledData extends OrderMessageData {
  refund: string | null;
}

/** New paid order, to the sales inbox (CONTACT_INBOX). */
export interface NewOrderInternalData {
  orderNumber: string;
  total: string;
  payment: string;
  /** One line per item: "2 × Shielded Boxer Brief · Black · M". */
  lines: string[];
  customer: string;
  phone: string;
  email: string | null;
  address: string;
  eta: string | null;
}

export interface ReturnMessageData {
  firstName: string;
  orderNumber: string;
  returnNumber: string;
  itemsSummary: string;
  /** "₹899". */
  amount: string;
  refundTo: "original" | "store_credit";
  awb: string | null;
  orderUrl: string;
}

const hi = (name: string) => (name ? `Hi ${escapeHtml(name)},` : "Hi,");
const button = (href: string, label: string) =>
  `<p style="margin:24px 0 0"><a href="${escapeHtml(href)}" style="display:inline-block;background:#1c1c1a;color:#ffffff;padding:12px 20px;text-decoration:none;font-size:13px">${escapeHtml(label)}</a></p>`;

/**
 * Builds a template with one sentence used for SMS / WhatsApp and the email
 * preheader. SMS needs a DLT-approved template id per key (MSG91_TEMPLATE_IDS).
 */
function simple<D extends { firstName: string; orderUrl: string }>(opts: {
  key: string;
  subject: (d: D) => string;
  heading: (d: D) => string;
  line: (d: D) => string;
  body: (d: D) => string;
  cta: string;
  whatsapp: string;
  vars: (d: D) => Record<string, string>;
}): NotificationTemplate<D> {
  return {
    category: "transactional",
    email: (d) => ({
      subject: opts.subject(d),
      text: `${d.firstName ? `Hi ${d.firstName},\n\n` : ""}${opts.line(d)}\n\n${d.orderUrl}`,
      html: emailLayout({
        preheader: opts.line(d),
        heading: opts.heading(d),
        bodyHtml: `<p style="margin:0 0 16px">${hi(d.firstName)}</p>${opts.body(d)}${button(d.orderUrl, opts.cta)}`,
      }),
    }),
    sms: { text: opts.line, templateId: (cfg) => cfg.MSG91_TEMPLATE_IDS[opts.key], vars: opts.vars },
    whatsapp: {
      template: opts.whatsapp,
      language: "en",
      text: opts.line,
      params: (d) => Object.values(opts.vars(d)),
    },
  };
}

export const orderConfirmed = simple<OrderMessageData>({
  key: "order.confirmed",
  subject: (d) => `Order ${d.orderNumber} confirmed`,
  heading: () => "Thanks, your order is in",
  line: (d) =>
    `SWEAR order ${d.orderNumber} (${d.total}) is confirmed.${d.etaLabel ? ` Arrives ${d.etaLabel}.` : ""}`,
  body: (d) =>
    `<p style="margin:0 0 12px">We've got order <b>${escapeHtml(d.orderNumber)}</b>: ${escapeHtml(d.itemsSummary)}.</p>
<p style="margin:0 0 12px">Total <b>${escapeHtml(d.total)}</b>${d.etaLabel ? ` · arriving <b>${escapeHtml(d.etaLabel)}</b>` : ""}.</p>
<p style="margin:0;color:#6e6d68">Your GST invoice is in your account. We'll message you when it ships.</p>`,
  cta: "View order",
  whatsapp: "order_confirmed",
  vars: (d) => ({ order: d.orderNumber, total: d.total }),
});

export const orderShipped = simple<OrderMessageData>({
  key: "order.shipped",
  subject: (d) => `Order ${d.orderNumber} has shipped`,
  heading: () => "It's on the way",
  line: (d) =>
    `SWEAR order ${d.orderNumber} has shipped${d.courier ? ` with ${d.courier}` : ""}.${d.trackingUrl ? ` Track: ${d.trackingUrl}` : ""}`,
  body: (d) =>
    `<p style="margin:0 0 12px">Order <b>${escapeHtml(d.orderNumber)}</b> left our warehouse${d.courier ? ` with ${escapeHtml(d.courier)}` : ""}.</p>
${d.etaLabel ? `<p style="margin:0">Expected <b>${escapeHtml(d.etaLabel)}</b>.</p>` : ""}${d.trackingUrl ? button(d.trackingUrl, "Track parcel") : ""}`,
  cta: "View order",
  whatsapp: "order_shipped",
  vars: (d) => ({ order: d.orderNumber, tracking: d.trackingUrl ?? d.orderUrl }),
});

export const orderOutForDelivery = simple<OrderMessageData>({
  key: "order.out_for_delivery",
  subject: (d) => `Order ${d.orderNumber} is out for delivery`,
  heading: () => "Arriving today",
  line: (d) => `SWEAR order ${d.orderNumber} is out for delivery today.`,
  body: (d) =>
    `<p style="margin:0">Order <b>${escapeHtml(d.orderNumber)}</b> is out for delivery and should reach you today.</p>`,
  cta: "View order",
  whatsapp: "order_out_for_delivery",
  vars: (d) => ({ order: d.orderNumber }),
});

export const orderDelivered = simple<OrderMessageData>({
  key: "order.delivered",
  subject: (d) => `Order ${d.orderNumber} delivered`,
  heading: () => "Delivered",
  line: (d) => `SWEAR order ${d.orderNumber} was delivered. Anything damaged? Tell us within 48 hours.`,
  body: (d) =>
    `<p style="margin:0 0 12px">Order <b>${escapeHtml(d.orderNumber)}</b> was delivered.</p>
<p style="margin:0;color:#6e6d68">If anything arrived damaged, reply to this email within 48 hours with photos and we'll replace it.</p>`,
  cta: "View order",
  whatsapp: "order_delivered",
  vars: (d) => ({ order: d.orderNumber }),
});

export const orderCancelled = simple<OrderCancelledData>({
  key: "order.cancelled",
  subject: (d) => `Order ${d.orderNumber} cancelled`,
  heading: () => "Your order is cancelled",
  line: (d) =>
    `SWEAR order ${d.orderNumber} has been cancelled.${d.refund ? ` Your refund of ${d.refund} will reach your original payment method in 5–7 working days.` : ""}`,
  body: (d) =>
    `<p style="margin:0 0 12px">Order <b>${escapeHtml(d.orderNumber)}</b> (${escapeHtml(d.itemsSummary)}) has been cancelled.</p>
${d.refund ? `<p style="margin:0 0 12px">We've refunded <b>${escapeHtml(d.refund)}</b> to your original payment method. It usually shows up in 5–7 working days.</p>` : ""}<p style="margin:0;color:#6e6d68">Questions? Just reply to this email.</p>`,
  cta: "View order",
  whatsapp: "order_cancelled",
  vars: (d) => ({ order: d.orderNumber, refund: d.refund ?? d.total }),
});

export const returnRequested = simple<ReturnMessageData>({
  key: "return.requested",
  subject: (d) => `Return ${d.returnNumber} requested`,
  heading: () => "Return requested",
  line: (d) =>
    `We've got your SWEAR return ${d.returnNumber} for order ${d.orderNumber}. We'll book a pickup and message you.`,
  body: (d) =>
    `<p style="margin:0 0 12px">Return <b>${escapeHtml(d.returnNumber)}</b> for order ${escapeHtml(d.orderNumber)}: ${escapeHtml(d.itemsSummary)}.</p>
<p style="margin:0;color:#6e6d68">A courier will collect them. Keep the pairs packed (washed is fine).</p>`,
  cta: "View return",
  whatsapp: "return_requested",
  vars: (d) => ({ ret: d.returnNumber, order: d.orderNumber }),
});

export const returnPickupScheduled = simple<ReturnMessageData>({
  key: "return.pickup_scheduled",
  subject: (d) => `Pickup booked for return ${d.returnNumber}`,
  heading: () => "Pickup booked",
  line: (d) =>
    `Pickup for SWEAR return ${d.returnNumber} is booked${d.awb ? ` (AWB ${d.awb})` : ""}. The courier will call before coming.`,
  body: (d) =>
    `<p style="margin:0">A courier will collect return <b>${escapeHtml(d.returnNumber)}</b>${d.awb ? ` (AWB ${escapeHtml(d.awb)})` : ""} and call before arriving.</p>`,
  cta: "View return",
  whatsapp: "return_pickup",
  vars: (d) => ({ ret: d.returnNumber }),
});

export const returnRefunded = simple<ReturnMessageData>({
  key: "return.refunded",
  subject: (d) => `Refund of ${d.amount} for return ${d.returnNumber}`,
  heading: () => "Refund on its way",
  line: (d) =>
    d.refundTo === "store_credit"
      ? `${d.amount} store credit added for SWEAR return ${d.returnNumber}.`
      : `${d.amount} refunded for SWEAR return ${d.returnNumber}. Banks take 5–7 working days.`,
  body: (d) =>
    d.refundTo === "store_credit"
      ? `<p style="margin:0">We've added <b>${escapeHtml(d.amount)}</b> store credit to your account for return ${escapeHtml(d.returnNumber)}. It's applied at checkout.</p>`
      : `<p style="margin:0">We've refunded <b>${escapeHtml(d.amount)}</b> to your original payment method for return ${escapeHtml(d.returnNumber)}. Banks usually take 5–7 working days.</p>`,
  cta: "View return",
  whatsapp: "return_refunded",
  vars: (d) => ({ ret: d.returnNumber, amount: d.amount }),
});

export const orderInternal: NotificationTemplate<NewOrderInternalData> = {
  category: "transactional",
  email: (d) => ({
    subject: `New order ${d.orderNumber} · ${d.total} paid`,
    text: [
      `New paid order ${d.orderNumber}: ${d.total} (${d.payment})`,
      "",
      ...d.lines,
      "",
      `Customer: ${d.customer} · ${d.phone}${d.email ? ` · ${d.email}` : ""}`,
      `Ship to: ${d.address}`,
      ...(d.eta ? [`Delivery: ${d.eta}`] : []),
    ].join("\n"),
    html: emailLayout({
      preheader: `${d.total} · ${d.lines.join(", ")}`,
      heading: `New order ${d.orderNumber}`,
      bodyHtml: `<p style="margin:0 0 12px"><b>${escapeHtml(d.total)}</b> paid · ${escapeHtml(d.payment)}</p>
<ul style="margin:0 0 16px;padding-left:18px">${d.lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>
<p style="margin:0 0 6px"><b>${escapeHtml(d.customer)}</b> · ${escapeHtml(d.phone)}${d.email ? ` · ${escapeHtml(d.email)}` : ""}</p>
<p style="margin:0 0 6px;color:#6e6d68">${escapeHtml(d.address)}</p>${d.eta ? `\n<p style="margin:0;color:#6e6d68">Delivery ${escapeHtml(d.eta)}</p>` : ""}`,
    }),
  }),
};
