import { emailLayout, escapeHtml } from "./layout";
import type { NotificationTemplate } from "./template.types";

export interface StaffAccessRequestData {
  name: string;
  email: string;
  reason: string;
  reviewUrl: string;
}

/** To every active super admin when someone asks for a portal account. */
export const staffAccessRequest: NotificationTemplate<StaffAccessRequestData> = {
  category: "transactional",
  email: (d) => ({
    subject: `Admin portal: ${d.name} asked for access`,
    text: `${d.name} <${d.email}> asked for an admin portal account.\n\n${d.reason || "(no reason given)"}\n\nApprove or decline: ${d.reviewUrl}`,
    html: emailLayout({
      preheader: `${d.email} asked for access`,
      heading: `${d.name} asked for portal access`,
      bodyHtml: `<p style="margin:0 0 12px">${escapeHtml(d.email)}</p>
<p style="margin:0 0 16px;color:#6e6d68;border-left:2px solid #e2e0d8;padding-left:12px">${escapeHtml(d.reason || "No reason given")}</p>
<p style="margin:0"><a href="${escapeHtml(d.reviewUrl)}" style="display:inline-block;background:#1c1c1a;color:#ffffff;padding:12px 20px;text-decoration:none;font-size:13px">Review the request</a></p>`,
    }),
  }),
};

export interface StaffEmailChangedData {
  name: string;
  oldEmail: string;
  newEmail: string;
  at: string;
}

/** To the OLD address after a portal email change (both addresses were verified). */
export const staffEmailChanged: NotificationTemplate<StaffEmailChangedData> = {
  category: "transactional",
  email: (d) => ({
    subject: "Your SWEAR admin portal email was changed",
    text: `Hi ${d.name},\n\nThe email on your admin portal account was changed from ${d.oldEmail} to ${d.newEmail} (${d.at}).\n\nIf this wasn't you, tell a super admin straight away.`,
    html: emailLayout({
      preheader: `Your portal email is now ${d.newEmail}`,
      heading: "Your portal email was changed",
      bodyHtml: `<p style="margin:0 0 12px">Hi ${escapeHtml(d.name)},</p>
<p style="margin:0 0 12px">The email on your admin portal account was changed from <b>${escapeHtml(d.oldEmail)}</b> to <b>${escapeHtml(d.newEmail)}</b> (${escapeHtml(d.at)}).</p>
<p style="margin:0;color:#b04a2f">If this wasn't you, tell a super admin straight away.</p>`,
    }),
  }),
};
