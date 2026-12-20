import { describe, expect, it } from "vitest";
import {
  addDaysISO,
  daysBetweenISO,
  daysUntil,
  formatLongDate,
  isValidDateISO,
  toDateISO,
  todayISO,
} from "@/lib/dates";

describe("date helpers", () => {
  it("formats local dates without UTC drift", () => {
    expect(toDateISO(new Date(2026, 11, 18, 0, 30))).toBe("2026-12-18");
    expect(toDateISO(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(todayISO(new Date(2026, 6, 4, 12))).toBe("2026-07-04");
  });

  it("validates strict ISO calendar dates", () => {
    expect(isValidDateISO("2026-12-18")).toBe(true);
    expect(isValidDateISO("2024-02-29")).toBe(true);
    expect(isValidDateISO("2025-02-29")).toBe(false);
    expect(isValidDateISO("2026-13-01")).toBe(false);
    expect(isValidDateISO("2026-00-10")).toBe(false);
    expect(isValidDateISO("2026-04-31")).toBe(false);
    expect(isValidDateISO("2026-4-3")).toBe(false);
    expect(isValidDateISO("1899-12-31")).toBe(false);
    expect(isValidDateISO("3000-01-01")).toBe(false);
    expect(isValidDateISO("not-a-date")).toBe(false);
    expect(isValidDateISO(20261218)).toBe(false);
    expect(isValidDateISO(null)).toBe(false);
  });

  it("adds and subtracts days across month, year and leap boundaries", () => {
    expect(addDaysISO("2026-12-18", 1)).toBe("2026-12-19");
    expect(addDaysISO("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysISO("2026-01-01", -1)).toBe("2025-12-31");
    expect(addDaysISO("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysISO("2024-02-29", 1)).toBe("2024-03-01");
    expect(addDaysISO("2025-02-28", 1)).toBe("2025-03-01");
    expect(addDaysISO("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("computes signed day differences", () => {
    expect(daysBetweenISO("2026-12-18", "2026-12-18")).toBe(0);
    expect(daysBetweenISO("2026-12-18", "2026-12-25")).toBe(7);
    expect(daysBetweenISO("2026-12-25", "2026-12-18")).toBe(-7);
    expect(daysBetweenISO("2026-12-31", "2027-01-02")).toBe(2);
  });

  it("computes days until a future date relative to a supplied now", () => {
    const now = new Date(2026, 11, 18, 23, 59);
    expect(daysUntil("2026-12-18", now)).toBe(0);
    expect(daysUntil("2026-12-28", now)).toBe(10);
    expect(daysUntil("2026-12-10", now)).toBe(-8);
  });

  it("formats long dates in UTC", () => {
    expect(formatLongDate("2026-12-18")).toBe("18 December 2026");
    expect(formatLongDate("2024-02-29", "en-US")).toBe("February 29, 2024");
  });
});
