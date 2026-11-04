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

/** What a portal link does (one template, worded per purpose). */
export type StaffLinkPurpose =
  "login" | "invite" | "activate" | "reset" | "email_current" | "email_new" | "apply";

export interface StaffLinkData {
  purpose: StaffLinkPurpose;
  name: string;
  url: string;
  /** "15 minutes", "3 days". */
  expiresIn: string;
  /** Email change: the address being moved to. */
  newEmail?: string;
}

const LINK_COPY: Record<
  StaffLinkPurpose,
  (d: StaffLinkData) => { subject: string; heading: string; lead: string; cta: string }
> = {
  login: () => ({
    subject: "Your SWEAR admin portal sign-in link",
    heading: "Sign in to the admin portal",
    lead: "Someone (hopefully you) entered your password on the SWEAR admin portal. Open this link to finish signing in.",
    cta: "Sign in",
  }),
  invite: () => ({
    subject: "You're invited to the SWEAR admin portal",
    heading: "Set up your admin portal account",
    lead: "An account was created for you on the SWEAR admin portal. Open this link to confirm your email and choose your password.",
    cta: "Set your password",
  }),
  activate: () => ({
    subject: "Verify your email and set your SWEAR admin portal password",
    heading: "Verify your email",
    lead: "You signed in to the SWEAR admin portal with a temporary password. Open this link to verify your email and set your own password; the temporary one stops working once you do.",
    cta: "Verify and set password",
  }),
  apply: () => ({
    subject: "Verify your email to continue your SWEAR application",
    heading: "Verify your email",
    lead: "Thanks for applying for a SWEAR sales account. Open this link to verify your email, then upload your documents and send the application for review.",
    cta: "Verify and continue",
  }),
  reset: () => ({
    subject: "Reset your SWEAR admin portal password",
    heading: "Choose a new password",
    lead: "A password reset was asked for your SWEAR admin portal account. Open this link to choose a new password.",
    cta: "Choose a new password",
  }),
  email_current: (d) => ({
    subject: "Confirm changing your SWEAR admin portal email",
    heading: "Confirm your email change",
    lead: `You asked to change your admin portal email to ${d.newEmail}. Open this link to confirm from this (current) address. The new address gets its own link; both are needed.`,
    cta: "Confirm the change",
  }),
  email_new: () => ({
    subject: "Confirm your new SWEAR admin portal email",
    heading: "Confirm your new email",
    lead: "This address was entered as the new email for a SWEAR admin portal account. Open this link to confirm it. The current address gets its own link; both are needed.",
    cta: "Confirm this email",
  }),
};

/** Magic links for the admin portal (sign-in, invite, password reset, email change). */
export const staffLink: NotificationTemplate<StaffLinkData> = {
  category: "transactional",
  email: (d) => {
    const c = LINK_COPY[d.purpose](d);
    const warn =
      "If you didn't ask for this, ignore this email and tell a super admin. Never forward this link.";
    return {
      subject: c.subject,
      text: `Hi ${d.name},\n\n${c.lead}\n\n${d.url}\n\nThe link works once and expires in ${d.expiresIn}.\n\n${warn}`,
      html: emailLayout({
        preheader: c.lead,
        heading: c.heading,
        bodyHtml: `<p style="margin:0 0 12px">Hi ${escapeHtml(d.name)},</p>
<p style="margin:0 0 20px">${escapeHtml(c.lead)}</p>
<p style="margin:0 0 20px"><a href="${escapeHtml(d.url)}" style="display:inline-block;background:#1c1c1a;color:#ffffff;padding:12px 20px;text-decoration:none;font-size:13px">${escapeHtml(c.cta)}</a></p>
<p style="margin:0 0 12px;color:#6e6d68;font-size:12px">The link works once and expires in ${escapeHtml(d.expiresIn)}.</p>
<p style="margin:0;color:#b04a2f;font-size:12px">${escapeHtml(warn)}</p>`,
      }),
    };
  },
};

export interface StaffApplicationReceivedData {
  name: string;
  email: string;
  phone: string;
  documents: number;
  reviewUrl: string;
}

/** To admins and super admins: an application with documents is waiting for review. */
export const staffApplicationReceived: NotificationTemplate<StaffApplicationReceivedData> = {
  category: "transactional",
  email: (d) => ({
    subject: `Admin portal: ${d.name} applied for a sales account`,
    text: `${d.name} <${d.email}>, ${d.phone}, applied for a sales account with ${d.documents} document(s).\n\nReview: ${d.reviewUrl}`,
    html: emailLayout({
      preheader: `${d.email} applied for a sales account`,
      heading: `${d.name} applied for a sales account`,
      bodyHtml: `<p style="margin:0 0 12px">${escapeHtml(d.email)} · ${escapeHtml(d.phone)} · ${d.documents} document(s)</p>
<p style="margin:0"><a href="${escapeHtml(d.reviewUrl)}" style="display:inline-block;background:#1c1c1a;color:#ffffff;padding:12px 20px;text-decoration:none;font-size:13px">Review the application</a></p>`,
    }),
  }),
};

export interface StaffApplicationDecidedData {
  name: string;
  approved: boolean;
  reason: string | null;
  loginUrl: string;
}

/** To the applicant: approved (sign in with the password you chose) or declined (with the reason). */
export const staffApplicationDecided: NotificationTemplate<StaffApplicationDecidedData> = {
  category: "transactional",
  email: (d) => ({
    subject: d.approved ? "Your SWEAR sales account is ready" : "Your SWEAR application",
    text: d.approved
      ? `Hi ${d.name},\n\nYour application was approved. Sign in with your email and the password you chose: ${d.loginUrl}`
      : `Hi ${d.name},\n\nYour application for a SWEAR sales account wasn't approved.${d.reason ? `\n\nReason: ${d.reason}` : ""}\n\nYou can apply again with updated documents.`,
    html: emailLayout({
      preheader: d.approved ? "Your application was approved" : "About your application",
      heading: d.approved ? "Your account is ready" : "About your application",
      bodyHtml: d.approved
        ? `<p style="margin:0 0 16px">Hi ${escapeHtml(d.name)}, your application was approved. Sign in with your email and the password you chose.</p>
<p style="margin:0"><a href="${escapeHtml(d.loginUrl)}" style="display:inline-block;background:#1c1c1a;color:#ffffff;padding:12px 20px;text-decoration:none;font-size:13px">Sign in</a></p>`
        : `<p style="margin:0 0 12px">Hi ${escapeHtml(d.name)}, your application for a SWEAR sales account wasn't approved.</p>
${d.reason ? `<p style="margin:0 0 12px;border-left:2px solid #e2e0d8;padding-left:12px">${escapeHtml(d.reason)}</p>` : ""}<p style="margin:0;color:#6e6d68">You can apply again with updated documents.</p>`,
    }),
  }),
};
