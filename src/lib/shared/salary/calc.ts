import type {
  LeaveOverride,
  SalaryBonus,
  SalaryMonth,
  SalaryRevision,
  SalaryTotals,
  SalaryYear,
} from "../types/salary";

/** "2026-02-01" → 28. */
export function daysInMonthOf(month: string): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "2026-11-27" → "2026-11-01". */
export function monthOf(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

export function monthsOfYear(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}-01`);
}

/** The revision in force in `month`: the latest one starting on or before it. */
export function revisionFor(revisions: SalaryRevision[], month: string): SalaryRevision | null {
  let found: SalaryRevision | null = null;
  for (const r of revisions) {
    if (r.effectiveMonth <= month && (!found || r.effectiveMonth > found.effectiveMonth)) found = r;
  }
  return found;
}

/** The spreadsheet rule: round(monthly salary ÷ days in month × (days − leave)), nearest rupee. */
export function monthSalary(monthlySalary: number, days: number, leaveDays: number): number {
  const paidDays = Math.max(0, days - leaveDays);
  // Multiply before dividing, and nudge by a hair so exact .5 values aren't lost to float error.
  return Math.round((monthlySalary * paidDays) / days + 1e-9);
}

const EMPTY: SalaryTotals = { salary: 0, bonus: 0, deduction: 0, leaveDays: 0, totalPay: 0 };

function addTotals(t: SalaryTotals, m: SalaryMonth): SalaryTotals {
  return {
    salary: t.salary + (m.salary ?? 0),
    bonus: t.bonus + m.bonusTotal,
    deduction: t.deduction + (m.deduction ?? 0),
    leaveDays: t.leaveDays + (m.monthlySalary != null ? m.leaveDays : 0),
    totalPay: t.totalPay + (m.totalPay ?? 0),
  };
}

export interface SalaryInput {
  year: number;
  /** Today's local date ("YYYY-MM-DD") — months after it are `expected`. */
  todayIso: string;
  revisions: SalaryRevision[];
  bonuses: SalaryBonus[];
  overrides: LeaveOverride[];
  /** Unpaid leave per month from attendance (full = 1, half = 0.5), keyed "YYYY-MM-01". */
  attendanceLeave: Record<string, number>;
}

export function computeSalaryYear(input: SalaryInput): SalaryYear {
  const revisions = [...input.revisions].sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth));
  const currentMonth = monthOf(input.todayIso);
  const overrideByMonth = new Map(input.overrides.map((o) => [o.month, o]));

  const months: SalaryMonth[] = monthsOfYear(input.year).map((month) => {
    const days = daysInMonthOf(month);
    const rate = revisionFor(revisions, month)?.monthlyAmount ?? null;
    const attendanceLeaveDays = input.attendanceLeave[month] ?? 0;
    const override = overrideByMonth.get(month);
    const leaveDays = Math.min(days, override ? override.leaveDays : attendanceLeaveDays);
    const leaveSource = override ? "override" : attendanceLeaveDays > 0 ? "attendance" : null;
    const bonuses = input.bonuses
      .filter((b) => b.month === month)
      .sort((a, b) => a.note.localeCompare(b.note));
    const bonusTotal = bonuses.reduce((s, b) => s + b.amount, 0);
    const salary = rate == null ? null : monthSalary(rate, days, leaveDays);
    return {
      month,
      days,
      monthlySalary: rate,
      leaveDays,
      leaveSource,
      attendanceLeaveDays,
      overrideNote: override?.note ?? null,
      paidDays: days - leaveDays,
      salary,
      deduction: rate == null || salary == null ? null : Math.round(rate - salary),
      bonuses,
      bonusTotal,
      totalPay: salary == null && bonusTotal === 0 ? null : (salary ?? 0) + bonusTotal,
      expected: month > currentMonth,
    };
  });

  const totals = months.filter((m) => !m.expected).reduce(addTotals, EMPTY);
  const projected = months.reduce(addTotals, EMPTY);

  // "Current" = in force this month; for a past year, at the end of that year.
  const asOf = input.year < Number(currentMonth.slice(0, 4)) ? `${input.year}-12-01` : currentMonth;
  const cur = revisionFor(revisions, asOf);
  let current: SalaryYear["current"] = null;
  if (cur) {
    const prev = [...revisions].reverse().find((r) => r.effectiveMonth < cur.effectiveMonth) ?? null;
    current = {
      monthlyAmount: cur.monthlyAmount,
      effectiveMonth: cur.effectiveMonth,
      previousAmount: prev?.monthlyAmount ?? null,
      changePercent: prev
        ? Math.round(((cur.monthlyAmount - prev.monthlyAmount) / prev.monthlyAmount) * 1000) / 10
        : null,
    };
  }

  return { year: input.year, months, revisions, totals, projected, current };
}

/** ₹ with Indian digit grouping: 125000 → "₹1,25,000". Paise only when present. */
export function formatRupees(amount: number): string {
  const hasPaise = Math.round(amount * 100) % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
}
