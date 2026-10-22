import type { PackageSize } from "./shipping.types";

/**
 * Package defaults per product kind (until real measurements exist): a pair
 * in its sleeve weighs ~120 g, the wash bag ~50 g, the mailer box ~100 g.
 */
export const PACKAGE_DEFAULTS = {
  pairKg: 0.12,
  accessoryKg: 0.05,
  boxKg: 0.1,
  small: { lengthCm: 25, breadthCm: 20, heightCm: 5 },
  large: { lengthCm: 30, breadthCm: 25, heightCm: 10 },
  /** Up to this many pairs fit the small box. */
  smallBoxPairs: 3,
};

export function packageFor(items: { kind: "brief" | "accessory"; units: number }[]): PackageSize {
  const pairs = items.filter((i) => i.kind === "brief").reduce((n, i) => n + i.units, 0);
  const accessories = items.filter((i) => i.kind === "accessory").reduce((n, i) => n + i.units, 0);
  const weightKg =
    Math.round(
      (PACKAGE_DEFAULTS.boxKg +
        pairs * PACKAGE_DEFAULTS.pairKg +
        accessories * PACKAGE_DEFAULTS.accessoryKg) *
        100,
    ) / 100;
  const box = pairs <= PACKAGE_DEFAULTS.smallBoxPairs ? PACKAGE_DEFAULTS.small : PACKAGE_DEFAULTS.large;
  return { weightKg: Math.max(0.5, weightKg), ...box };
}
