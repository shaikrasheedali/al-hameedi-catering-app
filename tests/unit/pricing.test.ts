import { describe, expect, it } from "vitest";
import {
  clamp,
  marginStatus,
  money,
  packageQuote,
  phoneLink,
  preciseMoney,
  pricingCurve,
  whatsappLink,
} from "@/lib/pricing";

const pkg = { basePrice: 500, minPlates: 50, maxPlates: 550, minDiscount: 0, maxDiscount: 25 };

describe("pricing", () => {
  it("clamps values to the default and custom ranges", () => {
    expect(clamp(-1)).toBe(0);
    expect(clamp(0.5)).toBe(0.5);
    expect(clamp(2)).toBe(1);
    expect(clamp(15, 10, 20)).toBe(15);
    expect(clamp(5, 10, 20)).toBe(10);
    expect(clamp(25, 10, 20)).toBe(20);
  });

  it("calculates a deterministic rolling-window quote", () => {
    const mid = packageQuote(pkg, 300);
    expect(mid.plates).toBe(300);
    expect(mid.progress).toBeCloseTo(0.5, 10);
    expect(mid.discount).toBeCloseTo(12.5, 10);
    expect(mid.perPlate).toBeCloseTo(437.5, 10);
    expect(mid.total).toBeCloseTo(131_250, 10);
    expect(mid.baseTotal).toBe(150_000);
    expect(mid.savings).toBeCloseTo(18_750, 10);
    expect(mid.inWindow).toBe(true);
  });

  it("clamps discounts below the minimum and above the maximum window", () => {
    const low = packageQuote(pkg, 10);
    expect(low.plates).toBe(10);
    expect(low.progress).toBe(0);
    expect(low.discount).toBe(0);
    expect(low.perPlate).toBe(500);
    expect(low.inWindow).toBe(false);

    const high = packageQuote(pkg, 1000);
    expect(high.progress).toBe(1);
    expect(high.discount).toBe(25);
    expect(high.perPlate).toBe(375);
    expect(high.total).toBe(375_000);
    expect(high.savings).toBe(125_000);
    expect(high.inWindow).toBe(false);
  });

  it("handles boundary plate counts as inside the window", () => {
    expect(packageQuote(pkg, 50).discount).toBe(0);
    expect(packageQuote(pkg, 50).inWindow).toBe(true);
    expect(packageQuote(pkg, 550).discount).toBe(25);
    expect(packageQuote(pkg, 550).inWindow).toBe(true);
  });

  it("sanitises invalid and fractional plate counts", () => {
    expect(packageQuote(pkg, Number.NaN).plates).toBe(50);
    expect(packageQuote(pkg, -20).plates).toBe(1);
    expect(packageQuote(pkg, 0).plates).toBe(1);
    expect(packageQuote(pkg, 123.6).plates).toBe(124);
    expect(packageQuote({ ...pkg, minPlates: 100, maxPlates: 100 }, 100).progress).toBe(0);
  });

  it("generates an ascending pricing curve with configurable points", () => {
    const curve = pricingCurve(pkg, 12);
    expect(curve).toHaveLength(12);
    expect(curve[0].plates).toBe(25);
    expect(curve[curve.length - 1].plates).toBe(605);
    for (let index = 1; index < curve.length; index++) {
      expect(curve[index].plates).toBeGreaterThanOrEqual(curve[index - 1].plates);
      expect(curve[index].perPlate).toBeLessThanOrEqual(curve[index - 1].perPlate);
    }
    expect(pricingCurve(pkg)).toHaveLength(32);
  });

  it("classifies margins into colour statuses", () => {
    expect(marginStatus(35)).toBe("green");
    expect(marginStatus(60)).toBe("green");
    expect(marginStatus(34.99)).toBe("amber");
    expect(marginStatus(18)).toBe("amber");
    expect(marginStatus(17.99)).toBe("red");
    expect(marginStatus(-5)).toBe("red");
  });

  it("formats currency in Indian rupees", () => {
    expect(money(0)).toBe("₹0");
    expect(money(Number.NaN)).toBe("₹0");
    expect(money(12_345.6)).toBe("₹12,346");
    expect(money(1_00_000)).toBe("₹1,00,000");
    expect(preciseMoney(0)).toBe("₹0.00");
    expect(preciseMoney(Number.NaN)).toBe("₹0.00");
    expect(preciseMoney(1234.5)).toBe("₹1,234.50");
  });

  it("normalises phone links and WhatsApp messages", () => {
    expect(phoneLink("98765 43210")).toBe("tel:+919876543210");
    expect(phoneLink("09876543210")).toBe("tel:+919876543210");
    expect(phoneLink("+91 98765 43210")).toBe("tel:+919876543210");
    expect(phoneLink("12345")).toBe("tel:+12345");
    expect(whatsappLink("9876543210", "Hello & welcome")).toBe(
      "https://wa.me/919876543210?text=Hello%20%26%20welcome",
    );
  });
});
