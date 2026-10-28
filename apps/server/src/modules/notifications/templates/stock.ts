import { emailLayout, escapeHtml } from "./layout";
import type { NotificationTemplate } from "./template.types";

export interface BackInStockData {
  firstName: string;
  /** "Shielded Boxer Brief". */
  productName: string;
  /** "Navy · M". */
  variant: string;
  url: string;
}

/** A wishlisted SKU with "Notify me" on is back (T19); respects the "Back in stock" switch. */
export const backInStock: NotificationTemplate<BackInStockData> = {
  category: "transactional",
  preference: "backInStock",
  email: (d) => ({
    subject: `Back in stock: ${d.productName} · ${d.variant}`,
    text: `${d.firstName ? `Hi ${d.firstName},\n\n` : ""}The ${d.productName} (${d.variant}) you asked about is back in stock. It may not last: ${d.url}`,
    html: emailLayout({
      preheader: `${d.productName} · ${d.variant} is back.`,
      heading: "It's back",
      bodyHtml: `<p style="margin:0 0 16px">${d.firstName ? `Hi ${escapeHtml(d.firstName)},` : "Hi,"}</p>
<p style="margin:0">The <b>${escapeHtml(d.productName)}</b> in ${escapeHtml(d.variant)} you asked about is back in stock.</p>
<p style="margin:24px 0 0"><a href="${escapeHtml(d.url)}" style="display:inline-block;background:#1c1c1a;color:#ffffff;padding:12px 20px;text-decoration:none;font-size:13px">Shop it now</a></p>
<p style="margin:24px 0 0;color:#6e6d68;font-size:12px">You got this because you tapped "Notify me" on your wishlist. Turn these off in your account's notification settings.</p>`,
    }),
  }),
};
