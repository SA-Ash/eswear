import { BOX_LOCK_DAYS } from "@eswear/shared";

import { IST_OFFSET_MS, istDate } from "../../infra/clock/ist";

export { istDate };
const DAY_MS = 24 * 3600 * 1000;

/** 06:00 IST on an IST date: when a box ships (and is charged). */
export function shipInstant(isoDate: string): Date {
  return new Date(new Date(`${isoDate}T06:00:00Z`).getTime() - IST_OFFSET_MS);
}

/** 00:00 IST, BOX_LOCK_DAYS before the ship date: the 02:00 lock cron that night picks it up. */
export function lockInstant(scheduledFor: Date): Date {
  const date = istDate(scheduledFor);
  const midnightIst = new Date(new Date(`${date}T00:00:00Z`).getTime() - IST_OFFSET_MS);
  return new Date(midnightIst.getTime() - BOX_LOCK_DAYS * DAY_MS);
}

/** Same day of month `months` later (clamped to the month's last day), IST. */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  return new Date(new Date(`${isoDate}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** A box's ship / lock instants for an IST date. */
export const boxDates = (isoDate: string) => {
  const scheduledFor = shipInstant(isoDate);
  return { scheduledFor, locksAt: lockInstant(scheduledFor) };
};
