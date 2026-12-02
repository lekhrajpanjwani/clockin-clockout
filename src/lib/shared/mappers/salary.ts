import type {
  LeaveOverride,
  LeaveOverrideRow,
  SalaryBonus,
  SalaryBonusRow,
  SalaryRevision,
  SalaryRevisionRow,
} from "../types/salary";

/** Postgres numeric arrives as a string through PostgREST; dates as "YYYY-MM-DD". */
export const toSalaryRevision = (r: SalaryRevisionRow): SalaryRevision => ({
  id: r.id,
  effectiveMonth: r.effective_month,
  monthlyAmount: Number(r.monthly_amount),
  note: r.note ?? null,
});

export const toSalaryBonus = (r: SalaryBonusRow): SalaryBonus => ({
  id: r.id,
  month: r.month,
  amount: Number(r.amount),
  note: r.note,
});

export const toLeaveOverride = (r: LeaveOverrideRow): LeaveOverride => ({
  month: r.month,
  leaveDays: Number(r.leave_days),
  note: r.note ?? null,
});
