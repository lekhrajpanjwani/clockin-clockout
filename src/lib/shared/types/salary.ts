/** Salary — see docs/07-salary-plan.md. Months are "YYYY-MM-01". */

export interface SalaryRevision {
  id: string;
  effectiveMonth: string;
  monthlyAmount: number;
  note: string | null;
}

export interface SalaryBonus {
  id: string;
  month: string;
  amount: number;
  note: string;
}

export interface LeaveOverride {
  month: string;
  leaveDays: number;
  note: string | null;
}

export type LeaveSource = "attendance" | "override";

export interface SalaryMonth {
  month: string;
  /** Calendar days in the month (28–31). */
  days: number;
  /** The salary rate in force that month; null before the first entry. */
  monthlySalary: number | null;
  /** Unpaid leave used for the calculation (override if set, else attendance). */
  leaveDays: number;
  leaveSource: LeaveSource | null;
  /** What attendance says, even when an override replaces it. */
  attendanceLeaveDays: number;
  overrideNote: string | null;
  paidDays: number;
  /** round(monthlySalary ÷ days × paidDays); null before the first entry. */
  salary: number | null;
  /** monthlySalary − salary. */
  deduction: number | null;
  bonuses: SalaryBonus[];
  bonusTotal: number;
  /** salary + bonuses (bonuses alone if there is no salary yet). */
  totalPay: number | null;
  /** A month after the current one: an estimate from the current salary and planned leave. */
  expected: boolean;
}

export interface SalaryTotals {
  salary: number;
  bonus: number;
  deduction: number;
  leaveDays: number;
  totalPay: number;
}

export interface SalaryYear {
  year: number;
  months: SalaryMonth[];
  /** Every revision, oldest first (not only this year's). */
  revisions: SalaryRevision[];
  /** Months up to and including the current one. */
  totals: SalaryTotals;
  /** The whole year, including expected months. */
  projected: SalaryTotals;
  current: {
    monthlyAmount: number;
    effectiveMonth: string;
    /** The revision before it, for the "+x%" label. */
    previousAmount: number | null;
    changePercent: number | null;
  } | null;
}

/** Raw rows (snake_case; numerics may arrive as strings). */
export interface SalaryRevisionRow {
  id: string;
  effective_month: string;
  monthly_amount: number | string;
  note: string | null;
}
export interface SalaryBonusRow {
  id: string;
  month: string;
  amount: number | string;
  note: string;
}
export interface LeaveOverrideRow {
  month: string;
  leave_days: number | string;
  note: string | null;
}
