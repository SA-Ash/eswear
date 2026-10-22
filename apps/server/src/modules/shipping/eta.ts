const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Today's date in IST as `YYYY-MM-DD`. */
export function istToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "Oct 25" (screen 04b). */
export function shortDay(isoDate: string): string {
  const [, m, d] = isoDate.split("-").map(Number);
  return `${MONTHS[m! - 1]} ${d}`;
}

/** "Oct 25 – Oct 27", or "Oct 24" when both ends are the same day. */
export function etaLabel(from: string, to: string): string {
  return from === to ? shortDay(from) : `${shortDay(from)} – ${shortDay(to)}`;
}

/** Orders after this hour (IST) are packed the next day. */
export const DISPATCH_CUTOFF_HOUR_IST = 14;

/** Day the parcel leaves the warehouse: today before the cut-off, otherwise tomorrow. */
export function dispatchDate(now = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(
      now,
    ),
  );
  return hour < DISPATCH_CUTOFF_HOUR_IST ? istToday(now) : addDays(istToday(now), 1);
}
