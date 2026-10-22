/**
 * GST rates by HSN. **UNCONFIRMED — decisions.md §2: the CA must confirm the
 * HSN codes and slabs before launch.** Defaults follow the apparel rule in
 * force from Sept 2025: 5% when the selling price per piece is ≤ ₹2,500,
 * 18% above. Override with GST_RULES_JSON, e.g.
 *   {"6107":{"thresholdPaise":250000,"lowRate":5,"highRate":18},"default":{"lowRate":18,"highRate":18}}
 * Prices are GST inclusive, so tax is carved out of the price, never added.
 */
export interface GstRule {
  /** Per-piece selling price at or below this uses `lowRate`. Omit for a flat rate (`lowRate`). */
  thresholdPaise?: number;
  lowRate: number;
  highRate: number;
}

export const DEFAULT_GST_RULES: Record<string, GstRule> = {
  "6107": { thresholdPaise: 250_000, lowRate: 5, highRate: 18 },
  "6307": { thresholdPaise: 250_000, lowRate: 5, highRate: 18 },
  default: { lowRate: 18, highRate: 18 },
};

export function parseGstRules(json?: string): Record<string, GstRule> {
  if (!json) return DEFAULT_GST_RULES;
  const parsed = JSON.parse(json) as Record<string, GstRule>;
  return { ...DEFAULT_GST_RULES, ...parsed };
}

export function gstRate(rules: Record<string, GstRule>, hsn: string, perPiecePaise: number): number {
  const rule = rules[hsn] ?? rules.default ?? DEFAULT_GST_RULES.default!;
  if (rule.thresholdPaise === undefined) return rule.lowRate;
  return perPiecePaise <= rule.thresholdPaise ? rule.lowRate : rule.highRate;
}

/** Splits a GST-inclusive amount into taxable value and tax (tax = gross − taxable, so they always add up). */
export function splitInclusive(grossPaise: number, ratePercent: number): { taxable: number; tax: number } {
  const taxable = Math.round((grossPaise * 100) / (100 + ratePercent));
  return { taxable, tax: grossPaise - taxable };
}
