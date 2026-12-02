# Salary — monthly salary, yearly revision, bonus, unpaid leave

Status: **implemented** on branch `feat/salary` (plan frozen 2026-12-03)

Scope agreed:

1. A new **Salary** menu where the user sees each month's salary
2. A **fixed monthly salary**, decided every year in **January** (a revision can also be recorded in another month)
3. **Bonuses** added on top (e.g. Diwali bonus)
4. **Leave is unpaid** — it reduces that month's salary

Out of scope for now: payslip breakdown (basic/HRA/PF/tax), multiple currencies, deduction for missed days, salary in the attendance CSV.

---

## 1. Decisions

| Topic                 | Decision                                                                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Salary amount         | The **monthly salary as decided each year** (e.g. ₹27,500 from Jan 2026). Entered by the user; stays until the next revision.                                                                    |
| Revision              | "₹X per month from <month>". Default month is **January**; any month allowed. Entered as a new amount or as a %; the page shows the % change.                                                    |
| Day rate              | **Monthly salary ÷ calendar days in that month** (28–31). Weekends count as paid days.                                                                                                           |
| Unpaid leave          | Full leave day = 1, half day = 0.5. **Missed weekdays are not deducted** (only flagged).                                                                                                         |
| Leave count           | **Taken from attendance**, with an optional **manual override per month** (for months not tracked in the app, or leave not marked). The page shows whether it is _from attendance_ or _entered_. |
| Override              | Replaces the attendance count for that month (does not add to it). 0 ≤ leave ≤ days in month, in steps of 0.5. A note is optional. Can be removed to go back to attendance.                      |
| Bonus                 | One-off amount in a month with a note (Diwali, performance, joining…). A month can have several. Added on top; not affected by leave.                                                            |
| Rounding              | **Each month's salary is rounded to the nearest rupee.** Bonuses are whole rupees.                                                                                                               |
| Months before history | Months before the first salary entry show blank (no salary).                                                                                                                                     |
| Future months         | Shown as **expected**, using the current salary and any leave already planned.                                                                                                                   |
| Currency / display    | ₹ only, Indian digit grouping (₹1,25,000). Amounts **hidden by default** behind a show/hide toggle.                                                                                              |
| Privacy               | Only the user can read their rows; writes go through server functions only. Amounts are kept out of error reports and the attendance CSV export.                                                 |

## 2. Calculation

```
days        = calendar days in the month (28–31)
leave       = override for the month, else Σ attendance leave (full = 1, half = 0.5)
paid days   = days − leave
salary      = round(monthly salary ÷ days × paid days)        ← nearest rupee
deduction   = monthly salary − salary
total pay   = salary + Σ bonuses in the month
```

Same as the user's spreadsheet (columns C–H), plus rounding and bonuses.

Worked examples (₹27,500 from Jan 2026):

| Month    | Days | Leave            | Paid days | Salary  | Bonus            | Total pay |
| -------- | ---- | ---------------- | --------- | ------- | ---------------- | --------- |
| Jan 2026 | 31   | 4 (entered)      | 27        | ₹23,952 | —                | ₹23,952   |
| Feb 2026 | 28   | 0                | 28        | ₹27,500 | —                | ₹27,500   |
| Sep 2026 | 30   | 7 (entered)      | 23        | ₹21,083 | —                | ₹21,083   |
| Nov 2026 | 30   | 2 (entered)      | 28        | ₹25,667 | ₹30,000 (Diwali) | ₹55,667   |
| Dec 2026 | 31   | 0.5 (attendance) | 30.5      | ₹27,056 | —                | ₹27,056   |

## 3. Data model (migration `0005_salary.sql`)

- `salary_revisions` — `id`, `user_id`, `effective_month` (date, 1st of month), `monthly_amount` (numeric(12,2) > 0), `note`, timestamps. Unique `(user_id, effective_month)`.
- `salary_bonuses` — `id`, `user_id`, `month` (date, 1st of month), `amount` (numeric(12,2) > 0), `note`, timestamps.
- `salary_leave_overrides` — `user_id`, `month` (date, 1st of month), `leave_days` (numeric(4,1), 0–31, step 0.5), `note`, timestamps. Primary key `(user_id, month)`.
- RLS: select own rows only. Insert/update/delete revoked from browser roles; writes go through `sal_*` functions executable only by `service_role` (same pattern as `att_*`).

## 4. API

- `GET /api/salary?year=2026` → `{ year, months: [12 × { month, days, monthlySalary, leaveDays, leaveSource: "attendance" | "override" | null, paidDays, salary, deduction, bonuses[], bonusTotal, totalPay, expected }], revisions[], totals }`
- `POST /api/salary/revisions` `{ effectiveMonth, monthlyAmount, note? }`; `PUT` / `DELETE /api/salary/revisions/:id`
- `POST /api/salary/bonuses` `{ month, amount, note }`; `PUT` / `DELETE /api/salary/bonuses/:id`
- `PUT /api/salary/leave/:month` `{ leaveDays, note? }` (override); `DELETE /api/salary/leave/:month` (back to attendance)

The calculation lives in one shared module (`src/lib/shared/salary/`) used by the API and covered by unit tests.

## 5. UI — Salary page

- New **Salary** item (₹ icon) in the desktop rail and the phone tab bar.
- **Top cards:** current monthly salary · this year's total · last revision (e.g. "+x% · Jan 2026") · bonuses this year · leave deducted this year.
- **Year table** (year picker): month, salary rate, leave days (with _from attendance_ / _entered_), paid days, salary, deduction, bonus, total pay; year total row; future months marked _expected_.
- **Revision history:** Jan 2025 ₹X → Jan 2026 ₹Y (+z%).
- **Actions:** Record revision · Add bonus · Set leave days for a month · edit/delete each entry.
- Show/hide amounts toggle (hidden by default).

## 6. Delivery

| Step | Work                                                                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Migration 0005 + DB tests (constraints, RLS, grants, functions)                                                                                         |
| 2    | Shared calculation + unit tests (28/30/31-day months, half days, override vs attendance, revision mid-history, future months, before history, rounding) |
| 3    | Netlify functions + API docs                                                                                                                            |
| 4    | Salary page, navigation, dialogs, show/hide; e2e tests (desktop + phone)                                                                                |
| 5    | Verify (types, lint, tests ×3 timezones, build, e2e), screenshots, commit on `feat/salary`                                                              |

Deploy order: run migration 0005 on Supabase **before** merging (the current app is unaffected by the new tables).
