import { emailLayout, escapeHtml } from "./layout";
import type { NotificationTemplate } from "./template.types";

export interface OpsAlertData {
  title: string;
  detail: string;
  severity: "warning" | "critical";
  /** Alert key, e.g. `job.failed:notifications`. */
  key: string;
  environment: string;
}

/** Internal ops alert (T20), to ALERT_EMAIL. */
export const opsAlert: NotificationTemplate<OpsAlertData> = {
  category: "transactional",
  email: (d) => ({
    subject: `[${d.environment}] ${d.severity === "critical" ? "CRITICAL" : "Warning"}: ${d.title}`,
    text: `${d.title}\n\n${d.detail}\n\nAlert: ${d.key} · ${d.environment}\nRunbooks: docs/runbooks/`,
    html: emailLayout({
      preheader: d.detail.slice(0, 100),
      heading: d.title,
      bodyHtml: `<p style="margin:0 0 12px;white-space:pre-wrap">${escapeHtml(d.detail)}</p>
<p style="margin:0;color:#6e6d68;font-size:12px">${escapeHtml(d.key)} · ${escapeHtml(d.environment)} · runbooks in docs/runbooks/</p>`,
    }),
  }),
};
