import { emailLayout, escapeHtml } from "./layout";
import type { NotificationTemplate } from "./template.types";

export interface ContactReceivedData {
  firstName: string;
  message: string;
}

export interface ContactInternalData {
  name: string;
  email: string;
  phone: string | null;
  message: string;
  signedIn: boolean;
}

export interface NewsletterConfirmData {
  confirmUrl: string;
  unsubscribeUrl: string;
}

const para = (text: string) => escapeHtml(text).replace(/\n/g, "<br>");

/** Copy to the sender of the contact form. */
export const contactReceived: NotificationTemplate<ContactReceivedData> = {
  category: "transactional",
  email: (d) => ({
    subject: "We've got your message",
    text: `Hi ${d.firstName},\n\nThanks for writing to SWEAR. We reply within one business day.\n\nYour message:\n${d.message}`,
    html: emailLayout({
      preheader: "We reply within one business day.",
      heading: "We've got your message",
      bodyHtml: `<p style="margin:0 0 16px">Hi ${escapeHtml(d.firstName)},</p>
<p style="margin:0 0 16px">Thanks for writing to SWEAR. We reply within one business day.</p>
<p style="margin:0;color:#6e6d68;border-left:2px solid #e2e0d8;padding-left:12px">${para(d.message)}</p>`,
    }),
  }),
};

/** To the team inbox (CONTACT_INBOX). */
export const contactInternal: NotificationTemplate<ContactInternalData> = {
  category: "transactional",
  email: (d) => ({
    subject: `Contact form: ${d.name}`,
    text: `From: ${d.name} <${d.email}>${d.phone ? `\nPhone: ${d.phone}` : ""}\nSigned in: ${d.signedIn ? "yes" : "no"}\n\n${d.message}`,
    html: emailLayout({
      preheader: d.message.slice(0, 100),
      heading: `Message from ${d.name}`,
      bodyHtml: `<p style="margin:0 0 12px">${escapeHtml(d.email)}${d.phone ? ` · ${escapeHtml(d.phone)}` : ""} · ${d.signedIn ? "customer account" : "guest"}</p>
<p style="margin:0">${para(d.message)}</p>`,
    }),
  }),
};

/** Double opt-in for the newsletter. */
export const newsletterConfirm: NotificationTemplate<NewsletterConfirmData> = {
  category: "transactional",
  email: (d) => ({
    subject: "Confirm your SWEAR subscription",
    text: `Confirm you'd like the SWEAR journal (about once a month): ${d.confirmUrl}\n\nDidn't ask for this? Ignore this email. Unsubscribe any time: ${d.unsubscribeUrl}`,
    html: emailLayout({
      preheader: "One click to confirm.",
      heading: "Confirm your subscription",
      bodyHtml: `<p style="margin:0 0 16px">The SWEAR journal: new releases and science updates, about once a month.</p>
<p style="margin:24px 0 0"><a href="${escapeHtml(d.confirmUrl)}" style="display:inline-block;background:#1c1c1a;color:#ffffff;padding:12px 20px;text-decoration:none;font-size:13px">Confirm subscription</a></p>
<p style="margin:24px 0 0;color:#6e6d68;font-size:12px">Didn't ask for this? Ignore this email. <a href="${escapeHtml(d.unsubscribeUrl)}" style="color:#6e6d68">Unsubscribe</a></p>`,
    }),
  }),
};

export interface ContactReplyData {
  firstName: string;
  reply: string;
  /** What they wrote, quoted under the answer. */
  original: string;
  staffName: string;
  replyTo: string;
}

/** A staff answer to a contact-form message (admin portal → Queries). Replies go to the team inbox. */
export const contactReply: NotificationTemplate<ContactReplyData> = {
  category: "transactional",
  email: (d) => ({
    subject: "Re: your message to SWEAR",
    replyTo: d.replyTo,
    text: `Hi ${d.firstName},\n\n${d.reply}\n\n${d.staffName}, SWEAR\n\n---\nYou wrote:\n${d.original}`,
    html: emailLayout({
      preheader: d.reply.slice(0, 100),
      heading: "A reply from SWEAR",
      bodyHtml: `<p style="margin:0 0 16px">Hi ${escapeHtml(d.firstName)},</p>
<p style="margin:0 0 16px">${para(d.reply)}</p>
<p style="margin:0 0 24px">${escapeHtml(d.staffName)}, SWEAR</p>
<p style="margin:0 0 6px;color:#6e6d68;font-size:12px">You wrote:</p>
<p style="margin:0;color:#6e6d68;border-left:2px solid #e2e0d8;padding-left:12px">${para(d.original)}</p>`,
    }),
  }),
};
