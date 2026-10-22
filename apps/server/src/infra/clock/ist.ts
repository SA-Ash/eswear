export const IST_OFFSET_MS = 5.5 * 3600 * 1000;

/** IST calendar date `YYYY-MM-DD` of an instant. */
export function istDate(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}
