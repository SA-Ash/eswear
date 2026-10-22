import { addMonths, boxDates, istDate } from "./refill-dates";

describe("refill dates (IST)", () => {
  it("ships at 06:00 IST and locks at 00:00 IST three days before", () => {
    const { scheduledFor, locksAt } = boxDates("2026-11-14");
    expect(scheduledFor.toISOString()).toBe("2026-11-14T00:30:00.000Z");
    expect(locksAt.toISOString()).toBe("2026-11-10T18:30:00.000Z"); // 00:00 IST on Nov 11
    expect(istDate(scheduledFor)).toBe("2026-11-14");
  });

  it("adds months, clamping to the end of the month", () => {
    expect(addMonths("2026-07-14", 4)).toBe("2026-11-14");
    expect(addMonths("2026-10-31", 4)).toBe("2027-02-28");
    expect(addMonths("2027-11-30", 3)).toBe("2028-02-29");
  });
});
