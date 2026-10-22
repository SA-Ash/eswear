const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Minimal branded HTML wrapper (inline styles: email clients ignore <style>). */
export function emailLayout(opts: { preheader: string; heading: string; bodyHtml: string }): string {
  return `<!doctype html>
<html lang="en">
<body style="margin:0;background:#f6f5f0;font-family:Helvetica,Arial,sans-serif;color:#1c1c1a">
<span style="display:none;max-height:0;overflow:hidden">${escape(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f5f0;padding:32px 16px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;padding:32px">
<tr><td style="font-size:20px;font-weight:700;letter-spacing:-0.5px">SWEAR</td></tr>
<tr><td style="padding-top:24px;font-family:Georgia,serif;font-size:28px;line-height:1.2">${escape(opts.heading)}</td></tr>
<tr><td style="padding-top:16px;font-size:14px;line-height:1.6">${opts.bodyHtml}</td></tr>
<tr><td style="padding-top:32px;font-size:11px;color:#6e6d68">eShieldz Healthcare Technologies Pvt. Ltd., Hyderabad · eswear.in</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

export { escape as escapeHtml };
