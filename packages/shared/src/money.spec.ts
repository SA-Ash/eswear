import { formatINR, paise, percentOf, roundHalfAwayFromZero, rupees } from "./money";

describe("money", () => {
  it("rejects non-integer paise", () => {
    expect(() => paise(10.5)).toThrow(TypeError);
  });

  it("converts rupees to paise", () => {
    expect(rupees(1499)).toBe(149900);
    expect(rupees(4.8)).toBe(480);
  });

  it("rounds halves away from zero", () => {
    expect(roundHalfAwayFromZero(12.5)).toBe(13);
    expect(roundHalfAwayFromZero(-12.5)).toBe(-13);
    expect(roundHalfAwayFromZero(12.49)).toBe(12);
  });

  it("takes percentages without float drift", () => {
    expect(percentOf(paise(149900), 40)).toBe(59960);
    // 15% of ₹899 = ₹134.85
    expect(percentOf(paise(89900), 15)).toBe(13485);
    // 15% of ₹2,697 = ₹404.55
    expect(percentOf(paise(269700), 15)).toBe(40455);
    // 10% of 5 paise = 0.5 → 1
    expect(percentOf(paise(5), 10)).toBe(1);
  });

  it("formats INR with Indian grouping", () => {
    expect(formatINR(paise(402100))).toBe("₹4,021");
    expect(formatINR(paise(14990000))).toBe("₹1,49,900");
    expect(formatINR(paise(402150))).toBe("₹4,021.50");
    expect(formatINR(paise(-67500))).toBe("−₹675");
    expect(formatINR(paise(0))).toBe("₹0");
  });
});
