import { emailLayout, escapeHtml } from "./layout";
import type { NotificationTemplate } from "./template.types";

export interface AccountDeletedData {
  firstName: string;
}

/** Sent to the address on file just before it's erased (DPDP deletion, T20). */
export const accountDeleted: NotificationTemplate<AccountDeletedData> = {
  category: "transactional",
  email: (d) => ({
    subject: "Your SWEAR account has been deleted",
    text: `${d.firstName ? `Hi ${d.firstName},\n\n` : ""}Your SWEAR account and personal details have been deleted, as you asked. We keep order invoices for as long as tax law requires, without your contact details. This is the last email we'll send to this address.`,
    html: emailLayout({
      preheader: "Your account and personal details have been deleted.",
      heading: "Your account has been deleted",
      bodyHtml: `<p style="margin:0 0 16px">${d.firstName ? `Hi ${escapeHtml(d.firstName)},` : "Hi,"}</p>
<p style="margin:0 0 16px">Your SWEAR account and personal details have been deleted, as you asked.</p>
<p style="margin:0;color:#6e6d68">We keep order invoices for as long as tax law requires, without your contact details. This is the last email we'll send to this address.</p>`,
    }),
  }),
};
