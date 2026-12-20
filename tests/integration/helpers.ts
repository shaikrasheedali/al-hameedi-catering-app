/** Round a number to 2 decimal places the same way the server does. */
export function roundMoneyTo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Minimal package pricing helper mirroring the public pricing curve. */
export function packageQuote(
  pkg: {
    basePrice: number;
    minPlates: number;
    maxPlates: number;
    minDiscount: number;
    maxDiscount: number;
  },
  plateCount: number,
) {
  const n = Math.max(1, Math.round(plateCount));
  const window = Math.max(1, pkg.maxPlates - pkg.minPlates);
  const t = Math.min(1, Math.max(0, (n - pkg.minPlates) / window));
  const discount = pkg.minDiscount + t * (pkg.maxDiscount - pkg.minDiscount);
  const perPlate = pkg.basePrice * (1 - discount / 100);
  return { total: n * perPlate, perPlate, discount, plates: n };
}
