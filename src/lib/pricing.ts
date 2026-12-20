export type PackagePricing = {
  basePrice: number;
  minPlates: number;
  maxPlates: number;
  minDiscount: number;
  maxDiscount: number;
};

export function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

export function packageQuote(pkg: PackagePricing, plateCount: number) {
  const n = Math.max(1, Math.round(Number.isFinite(plateCount) ? plateCount : pkg.minPlates));
  const window = Math.max(1, pkg.maxPlates - pkg.minPlates);
  const t = clamp((n - pkg.minPlates) / window);
  const discount = pkg.minDiscount + t * (pkg.maxDiscount - pkg.minDiscount);
  const perPlate = pkg.basePrice * (1 - discount / 100);
  const total = n * perPlate;
  const baseTotal = n * pkg.basePrice;
  return {
    plates: n,
    progress: t,
    discount,
    perPlate,
    total,
    baseTotal,
    savings: baseTotal - total,
    inWindow: n >= pkg.minPlates && n <= pkg.maxPlates,
  };
}

export function pricingCurve(pkg: PackagePricing, points = 32) {
  const start = Math.max(1, Math.floor(pkg.minPlates * 0.5));
  const end = Math.ceil(pkg.maxPlates * 1.1);
  return Array.from({ length: points }, (_, index) => {
    const plates = Math.round(start + ((end - start) * index) / (points - 1));
    return packageQuote(pkg, plates);
  });
}

/** Range bounds aligned to a step that keeps `minPlates` (and therefore the initial thumb) valid. */
export function packageSliderRange(pkg: Pick<PackagePricing, "minPlates" | "maxPlates">) {
  const minPlates = Math.max(1, Math.round(pkg.minPlates || 1));
  const maxPlates = Math.max(minPlates, Math.round(pkg.maxPlates || minPlates));
  const step = minPlates >= 10 && minPlates % 10 === 0 ? 10 : minPlates >= 5 && minPlates % 5 === 0 ? 5 : 1;
  const min = Math.max(step, Math.floor(Math.max(step, Math.floor(minPlates / 2)) / step) * step);
  const max = Math.max(minPlates, min + step, Math.ceil((maxPlates * 11) / (10 * step)) * step);
  return { min, max, step };
}

export function marginStatus(margin: number) {
  if (margin >= 35) return "green" as const;
  if (margin >= 18) return "amber" as const;
  return "red" as const;
}

export const money = (value: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value || 0);

export const preciseMoney = (value: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value || 0);

function normalizedPhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

export const phoneLink = (phone: string) => `tel:+${normalizedPhone(phone)}`;
export const whatsappLink = (phone: string, message: string) =>
  `https://wa.me/${normalizedPhone(phone)}?text=${encodeURIComponent(message)}`;
