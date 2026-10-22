import { addDays, dispatchDate, etaLabel, istToday } from "./eta";
import { packageFor } from "./package";

describe("delivery dates (IST)", () => {
  it("uses the IST calendar day", () => {
    expect(istToday(new Date("2026-10-22T20:00:00Z"))).toBe("2026-10-23"); // 01:30 IST next day
    expect(istToday(new Date("2026-10-22T10:00:00Z"))).toBe("2026-10-22");
  });

  it("dispatches the next day after the 14:00 IST cut-off", () => {
    expect(dispatchDate(new Date("2026-10-22T08:00:00Z"))).toBe("2026-10-22"); // 13:30 IST
    expect(dispatchDate(new Date("2026-10-22T09:00:00Z"))).toBe("2026-10-23"); // 14:30 IST
  });

  it("formats like screen 04b", () => {
    expect(etaLabel("2026-10-26", "2026-10-28")).toBe("Oct 26 – Oct 28");
    expect(etaLabel("2026-10-24", "2026-10-24")).toBe("Oct 24");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });
});

describe("package defaults", () => {
  it("sizes the box by pairs", () => {
    expect(
      packageFor([
        { kind: "brief", units: 3 },
        { kind: "accessory", units: 1 },
      ]),
    ).toEqual({ weightKg: 0.51, lengthCm: 25, breadthCm: 20, heightCm: 5 });
    expect(packageFor([{ kind: "brief", units: 1 }]).weightKg).toBe(0.5);
    expect(packageFor([{ kind: "brief", units: 6 }])).toMatchObject({ weightKg: 0.82, lengthCm: 30 });
  });
});
