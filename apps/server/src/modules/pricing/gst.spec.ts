import { DEFAULT_GST_RULES, gstRate, parseGstRules, splitInclusive } from "./gst";

describe("GST", () => {
  it("uses the per-piece slab for apparel", () => {
    expect(gstRate(DEFAULT_GST_RULES, "6107", 89_900)).toBe(5);
    expect(gstRate(DEFAULT_GST_RULES, "6107", 250_000)).toBe(5);
    expect(gstRate(DEFAULT_GST_RULES, "6107", 250_100)).toBe(18);
    expect(gstRate(DEFAULT_GST_RULES, "9999", 100)).toBe(18);
  });

  it("carves tax out of inclusive prices so the parts add up", () => {
    expect(splitInclusive(89_900, 5)).toEqual({ taxable: 85_619, tax: 4_281 });
    for (const gross of [1, 99, 7_900, 229_200, 1_234_567]) {
      const { taxable, tax } = splitInclusive(gross, 18);
      expect(taxable + tax).toBe(gross);
    }
  });

  it("merges overrides from config", () => {
    const rules = parseGstRules('{"6107":{"lowRate":12,"highRate":12}}');
    expect(gstRate(rules, "6107", 100)).toBe(12);
    expect(gstRate(rules, "6307", 100)).toBe(5);
  });
});
