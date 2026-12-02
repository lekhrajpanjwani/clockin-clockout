import { describe, expect, it } from "vitest";
import {
  computeSalaryYear,
  daysInMonthOf,
  formatRupees,
  monthSalary,
  revisionFor,
  type SalaryInput,
} from "../../src/lib/shared/salary/calc";
import {
  leaveOverrideSchema,
  salaryBonusSchema,
  salaryRevisionSchema,
} from "../../src/lib/shared/schemas/salary";
import type { SalaryRevision } from "../../src/lib/shared/types/salary";

const rev = (effectiveMonth: string, monthlyAmount: number): SalaryRevision => ({
  id: effectiveMonth,
  effectiveMonth,
  monthlyAmount,
  note: null,
});

/** The user's own 2026 sheet: ₹27,500 from January, leave per month. */
const SHEET_LEAVE = [4, 0, 0, 4, 1, 2, 2, 0, 7, 3, 2, 5];
const SHEET_SALARY = [
  23951.6129, 27500, 27500, 23833.33333, 26612.90323, 25666.66667, 25725.80645, 27500, 21083.33333,
  24838.70968, 25666.66667, 23064.51613,
];

describe("monthSalary (the spreadsheet rule, rounded to the rupee)", () => {
  it("matches every month of the user's 2026 sheet, rounded", () => {
    SHEET_LEAVE.forEach((leave, i) => {
      const days = daysInMonthOf(`2026-${String(i + 1).padStart(2, "0")}-01`);
      expect(monthSalary(27500, days, leave)).toBe(Math.round(SHEET_SALARY[i]!));
    });
  });

  it("handles 28/30/31-day months, half days and whole-month leave", () => {
    expect(daysInMonthOf("2026-02-01")).toBe(28);
    expect(daysInMonthOf("2028-02-01")).toBe(29);
    expect(daysInMonthOf("2026-11-01")).toBe(30);
    expect(monthSalary(27500, 31, 0.5)).toBe(27056); // 27,500 ÷ 31 × 30.5 = 27,056.45
    expect(monthSalary(27500, 30, 30)).toBe(0);
    expect(monthSalary(30000, 30, 1)).toBe(29000);
  });

  it("rounds exact halves up", () => {
    // 3 ÷ 2 × 1 = 1.5 → 2
    expect(monthSalary(3, 2, 1)).toBe(2);
  });
});

describe("revisionFor", () => {
  it("uses the latest revision starting on or before the month", () => {
    const revisions = [rev("2025-01-01", 25000), rev("2026-01-01", 27500), rev("2026-07-01", 30000)];
    expect(revisionFor(revisions, "2024-12-01")).toBeNull();
    expect(revisionFor(revisions, "2025-12-01")?.monthlyAmount).toBe(25000);
    expect(revisionFor(revisions, "2026-06-01")?.monthlyAmount).toBe(27500);
    expect(revisionFor(revisions, "2026-07-01")?.monthlyAmount).toBe(30000);
  });
});

describe("computeSalaryYear", () => {
  const base: SalaryInput = {
    year: 2026,
    todayIso: "2026-12-03",
    revisions: [rev("2025-01-01", 25000), rev("2026-01-01", 27500)],
    bonuses: [{ id: "b1", month: "2026-11-01", amount: 30000, note: "Diwali bonus" }],
    overrides: [
      { month: "2026-01-01", leaveDays: 4, note: null },
      { month: "2026-11-01", leaveDays: 2, note: "1 day not marked" },
    ],
    attendanceLeave: { "2026-11-01": 1, "2026-12-01": 0.5 },
  };

  it("takes the override when set, else attendance, and adds bonuses", () => {
    const y = computeSalaryYear(base);
    const jan = y.months[0]!;
    expect(jan).toMatchObject({ leaveDays: 4, leaveSource: "override", salary: 23952, deduction: 3548 });

    const nov = y.months[10]!;
    expect(nov).toMatchObject({
      leaveDays: 2,
      leaveSource: "override",
      attendanceLeaveDays: 1,
      overrideNote: "1 day not marked",
      salary: 25667,
      bonusTotal: 30000,
      totalPay: 55667,
      expected: false,
    });

    const dec = y.months[11]!;
    expect(dec).toMatchObject({ leaveDays: 0.5, leaveSource: "attendance", salary: 27056, paidDays: 30.5 });

    const feb = y.months[1]!;
    expect(feb).toMatchObject({ leaveDays: 0, leaveSource: null, salary: 27500, deduction: 0 });
  });

  it("marks months after the current one as expected and keeps them out of the totals", () => {
    const y = computeSalaryYear({ ...base, todayIso: "2026-10-15" });
    expect(y.months[9]!.expected).toBe(false);
    expect(y.months[10]!.expected).toBe(true);
    expect(y.totals.totalPay).toBe(y.months.slice(0, 10).reduce((s, m) => s + (m.totalPay ?? 0), 0));
    expect(y.projected.totalPay).toBeGreaterThan(y.totals.totalPay);
    expect(y.projected.bonus).toBe(30000);
    expect(y.totals.bonus).toBe(0);
  });

  it("leaves months before the first salary blank, but still shows a bonus there", () => {
    const y = computeSalaryYear({
      ...base,
      year: 2024,
      todayIso: "2026-12-03",
      bonuses: [{ id: "b0", month: "2024-10-01", amount: 5000, note: "Joining bonus" }],
    });
    expect(y.months[0]).toMatchObject({ monthlySalary: null, salary: null, totalPay: null });
    expect(y.months[9]).toMatchObject({ salary: null, bonusTotal: 5000, totalPay: 5000 });
    expect(y.current).toBeNull();
  });

  it("reports the current salary and the change from the previous revision", () => {
    expect(computeSalaryYear(base).current).toEqual({
      monthlyAmount: 27500,
      effectiveMonth: "2026-01-01",
      previousAmount: 25000,
      changePercent: 10,
    });
    // A past year shows what applied at its end.
    expect(computeSalaryYear({ ...base, year: 2025 }).current).toMatchObject({
      monthlyAmount: 25000,
      changePercent: null,
    });
  });

  it("sums the year so far: salary, bonus, leave and deductions", () => {
    const y = computeSalaryYear(base);
    // Jan 4 (override) + Nov 2 (override) + Dec 0.5 (attendance); Feb–Oct have no leave here.
    expect(y.totals.leaveDays).toBe(6.5);
    expect(y.totals.deduction).toBe(3548 + 1833 + 444);
    expect(y.totals.bonus).toBe(30000);
    expect(y.totals.salary).toBe(12 * 27500 - (3548 + 1833 + 444));
    expect(y.totals.totalPay).toBe(y.totals.salary + 30000);
  });
});

describe("formatRupees", () => {
  it("uses Indian digit grouping and hides zero paise", () => {
    expect(formatRupees(125000)).toBe("₹1,25,000");
    expect(formatRupees(27500)).toBe("₹27,500");
    expect(formatRupees(23951.61)).toBe("₹23,951.61");
  });
});

describe("schemas", () => {
  it("validates revisions, bonuses and overrides", () => {
    expect(
      salaryRevisionSchema.safeParse({ effectiveMonth: "2026-01-01", monthlyAmount: "27500" }).success,
    ).toBe(true);
    expect(salaryRevisionSchema.safeParse({ effectiveMonth: "2026-01-15", monthlyAmount: 1 }).success).toBe(
      false,
    );
    expect(salaryRevisionSchema.safeParse({ effectiveMonth: "2026-01-01", monthlyAmount: 0 }).success).toBe(
      false,
    );
    expect(salaryBonusSchema.safeParse({ month: "2026-11-01", amount: 30000, note: " " }).success).toBe(
      false,
    );
    expect(leaveOverrideSchema.safeParse({ leaveDays: 1.5 }).success).toBe(true);
    expect(leaveOverrideSchema.safeParse({ leaveDays: 1.25 }).success).toBe(false);
  });
});
