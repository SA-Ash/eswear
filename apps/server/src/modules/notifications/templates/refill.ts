import { emailLayout, escapeHtml } from "./layout";
import type { NotificationTemplate } from "./template.types";

export interface RefillMessageData {
  firstName: string;
  /** "Nov 14". */
  shipDate: string;
  /** "3 × Shielded Boxer Brief · Black, Graphite, Navy". */
  boxSummary: string;
  /** "₹2,292". */
  total: string;
  /** Link to edit the box / update payment. */
  url: string;
}

const hi = (name: string) => (name ? `Hi ${escapeHtml(name)},` : "Hi,");
const button = (href: string, label: string) =>
  `<p style="margin:24px 0 0"><a href="${escapeHtml(href)}" style="display:inline-block;background:#1c1c1a;color:#ffffff;padding:12px 20px;text-decoration:none;font-size:13px">${escapeHtml(label)}</a></p>`;

/** 5 days before a box ships; respects the "Refill reminders" switch. */
export const refillReminder: NotificationTemplate<RefillMessageData> = {
  category: "transactional",
  preference: "refillReminders",
  email: (d) => ({
    subject: `Your Refill box ships ${d.shipDate}`,
    text: `${d.firstName ? `Hi ${d.firstName},\n\n` : ""}Your next SWEAR Refill box (${d.boxSummary}, ${d.total}) ships ${d.shipDate}. Change sizes or colours, skip or delay it before it locks: ${d.url}`,
    html: emailLayout({
      preheader: `Your Refill box ships ${d.shipDate}. Edit it before it locks.`,
      heading: `Your box ships ${d.shipDate}`,
      bodyHtml: `<p style="margin:0 0 16px">${hi(d.firstName)}</p>
<p style="margin:0 0 12px">Next up: <b>${escapeHtml(d.boxSummary)}</b> · ${escapeHtml(d.total)}.</p>
<p style="margin:0;color:#6e6d68">Want different sizes or colours, or more time? Edit, skip or delay it before it locks (3 days before it ships).</p>${button(d.url, "Edit my box")}`,
    }),
  }),
  sms: {
    text: (d) => `Your SWEAR Refill box (${d.total}) ships ${d.shipDate}. Edit, skip or delay: ${d.url}`,
    templateId: (cfg) => cfg.MSG91_TEMPLATE_IDS["refill.reminder"],
    vars: (d) => ({ date: d.shipDate, url: d.url }),
  },
};

/** Every charge attempt for a box failed: the plan waits for a new payment method. */
export const refillPaymentFailed: NotificationTemplate<RefillMessageData> = {
  category: "transactional",
  email: (d) => ({
    subject: "We couldn't charge your Refill box",
    text: `${d.firstName ? `Hi ${d.firstName},\n\n` : ""}We tried to charge ${d.total} for your Refill box a few times without success, so your plan is on hold. Update your payment method to restart it: ${d.url}`,
    html: emailLayout({
      preheader: "Update your payment method to restart your Refill Plan.",
      heading: "Your Refill box is on hold",
      bodyHtml: `<p style="margin:0 0 16px">${hi(d.firstName)}</p>
<p style="margin:0 0 12px">We tried to charge <b>${escapeHtml(d.total)}</b> for your box (${escapeHtml(d.boxSummary)}) a few times, but it didn't go through.</p>
<p style="margin:0;color:#6e6d68">Your plan is on hold. Update your card or UPI and we'll restart it.</p>${button(d.url, "Update payment method")}`,
    }),
  }),
  sms: {
    text: (d) =>
      `We couldn't charge your SWEAR Refill box (${d.total}). Update your payment method: ${d.url}`,
    templateId: (cfg) => cfg.MSG91_TEMPLATE_IDS["refill.payment_failed"],
    vars: (d) => ({ total: d.total, url: d.url }),
  },
};
