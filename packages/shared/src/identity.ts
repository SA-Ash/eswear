/**
 * Indian mobile numbers → E.164 (`+919876543210`). Accepts the usual ways
 * people type them: "98765 43210", "+91 98765-43210", "09876543210",
 * "919876543210". Returns null if it isn't a valid Indian mobile.
 */
export function normalizePhone(input: string): string | null {
  let digits = input.replace(/[\s\-().]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("0") && digits.length === 11) digits = digits.slice(1);
  if (/^\d{10}$/.test(digits)) digits = `91${digits}`;
  return /^91[6-9]\d{9}$/.test(digits) ? `+${digits}` : null;
}

/** Lower-cases and trims; null if it doesn't look like an email address. */
export function normalizeEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;
}

/** "marcus.kade@email.com" → { firstName: "Marcus", lastName: "Kade" } (sign-up name prefill). */
export function namesFromEmail(email: string): { firstName: string; lastName: string } {
  const parts = (email.split("@")[0] ?? "")
    .split(/[._-]+/)
    .filter((p) => /^[a-z]+$/i.test(p))
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase());
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/** "Marcus Kade" → "MK"; falls back to "?". */
export function initialsOf(firstName?: string, lastName?: string): string {
  const s = `${firstName?.trim().charAt(0) ?? ""}${lastName?.trim().charAt(0) ?? ""}`.toUpperCase();
  return s || "?";
}
