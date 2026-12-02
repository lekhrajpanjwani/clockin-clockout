import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Gift,
  IndianRupee,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../components/ui/card";
import { Skeleton } from "../components/ui/skeleton";
import { ConfirmDialog } from "../components/feedback/ConfirmDialog";
import { StatCard } from "../features/attendance/components/StatCard";
import { Money } from "../features/salary/components/Money";
import { AmountsVisible } from "../features/salary/components/amountsVisible";
import { RevisionDialog } from "../features/salary/components/RevisionDialog";
import { BonusDialog } from "../features/salary/components/BonusDialog";
import { LeaveDaysDialog } from "../features/salary/components/LeaveDaysDialog";
import { dayCount, monthLabel } from "../features/salary/components/format";
import { useDeleteBonus, useDeleteRevision, useSalaryYear } from "../features/salary/hooks/useSalary";
import { useLocalTimezone } from "../hooks/useLocalTimezone";
import { formatRupees, monthOf } from "../lib/shared/salary/calc";
import { localDateString } from "../lib/shared/time/attendance";
import type { SalaryBonus, SalaryMonth, SalaryRevision } from "../lib/shared/types/salary";
import { cn } from "../utils/cn";

export function SalaryPage() {
  const timezone = useLocalTimezone();
  const todayIso = localDateString(new Date(), timezone);
  const thisYear = Number(todayIso.slice(0, 4));
  const thisMonth = monthOf(todayIso);
  const [year, setYear] = useState(thisYear);
  const [visible, setVisible] = useState(false);

  const { data, isLoading, isError, refetch } = useSalaryYear(year);

  const [revisionEdit, setRevisionEdit] = useState<{ open: boolean; revision: SalaryRevision | null }>({
    open: false,
    revision: null,
  });
  const [bonusEdit, setBonusEdit] = useState<{ open: boolean; bonus: SalaryBonus | null; month: string }>({
    open: false,
    bonus: null,
    month: thisMonth,
  });
  const [leaveMonth, setLeaveMonth] = useState<SalaryMonth | null>(null);
  const [deleting, setDeleting] = useState<
    { kind: "revision"; item: SalaryRevision } | { kind: "bonus"; item: SalaryBonus } | null
  >(null);
  const deleteRevision = useDeleteRevision();
  const deleteBonus = useDeleteBonus();

  const revisions = data?.revisions ?? [];
  const months = data?.months ?? [];
  const bonuses = months.flatMap((m) => m.bonuses);
  // New entries default to January (when salaries are revised): this year's
  // if it's still free, else next year's.
  const takenMonths = new Set(revisions.map((r) => r.effectiveMonth));
  const defaultRevisionMonth = takenMonths.has(`${thisYear}-01-01`)
    ? `${thisYear + 1}-01-01`
    : `${thisYear}-01-01`;
  const isCurrentYear = year === thisYear;
  const totals = isCurrentYear ? data?.totals : data?.projected;

  const addBonus = (month = year === thisYear ? thisMonth : `${year}-01-01`) =>
    setBonusEdit({ open: true, bonus: null, month });

  return (
    <AmountsVisible.Provider value={visible}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <PageHeader
            title="Salary"
            description="Monthly salary, bonuses and unpaid leave, month by month."
          />
          <div className="mb-6 flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              aria-label="Previous year"
              onClick={() => setYear((y) => y - 1)}
            >
              <ChevronLeft />
            </Button>
            <span className="w-14 text-center font-semibold tabular-nums" aria-live="polite">
              {year}
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label="Next year"
              onClick={() => setYear((y) => y + 1)}
              disabled={year >= thisYear + 1}
            >
              <ChevronRight />
            </Button>
            <Button variant="outline" onClick={() => setVisible((v) => !v)} aria-pressed={visible}>
              {visible ? <EyeOff /> : <Eye />}
              {visible ? "Hide amounts" : "Show amounts"}
            </Button>
          </div>
        </div>

        {isError ? (
          <Card className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="text-sm text-muted-foreground">Could not load the salary.</p>
            <Button variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          </Card>
        ) : !isLoading && revisions.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 p-10 text-center">
            <IndianRupee className="size-8 text-primary" />
            <p className="font-semibold">Start with your monthly salary</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Enter the salary decided for the year (e.g. ₹27,500 from January). Leave you mark in the app is
              deducted automatically.
            </p>
            <Button onClick={() => setRevisionEdit({ open: true, revision: null })}>
              <Plus />
              Record monthly salary
            </Button>
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard
                label="Monthly salary"
                value={
                  data?.current && visible
                    ? formatRupees(data.current.monthlyAmount)
                    : data?.current
                      ? "₹ ••••"
                      : "—"
                }
                {...(data?.current
                  ? {
                      sub: `from ${monthLabel(data.current.effectiveMonth)}${
                        data.current.changePercent != null
                          ? ` · ${data.current.changePercent > 0 ? "+" : ""}${data.current.changePercent}%`
                          : ""
                      }`,
                    }
                  : {})}
                loading={isLoading}
              />
              <StatCard
                label={
                  isCurrentYear
                    ? "Paid so far this year"
                    : year > thisYear
                      ? "Expected for the year"
                      : `Paid in ${year}`
                }
                value={totals && visible ? formatRupees(totals.totalPay) : "₹ ••••"}
                {...(isCurrentYear && data && visible && data.projected.totalPay !== data.totals.totalPay
                  ? { sub: `${formatRupees(data.projected.totalPay)} expected for the year` }
                  : {})}
                loading={isLoading}
              />
              <StatCard
                label="Bonuses"
                value={totals && visible ? formatRupees(totals.bonus) : "₹ ••••"}
                loading={isLoading}
              />
              <StatCard
                label="Leave deducted"
                value={totals && visible ? formatRupees(totals.deduction) : "₹ ••••"}
                {...(totals ? { sub: dayCount(totals.leaveDays) } : {})}
                loading={isLoading}
              />
            </div>

            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-6 pb-2 pt-5">
                <div>
                  <h2 className="text-base font-semibold">Month by month</h2>
                  <p className="text-[13px] text-muted-foreground">
                    Salary ÷ days in the month × (days − leave), rounded to the rupee, plus bonuses.
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => addBonus()}>
                  <Gift />
                  Add bonus
                </Button>
              </div>
              {isLoading ? (
                <div className="flex flex-col gap-2 p-6">
                  {Array.from({ length: 6 }, (_, i) => (
                    <Skeleton key={i} className="h-8 w-full" />
                  ))}
                </div>
              ) : (
                <SalaryTable
                  months={months}
                  onLeave={setLeaveMonth}
                  onBonus={addBonus}
                  thisMonth={thisMonth}
                />
              )}
            </Card>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
                  <div>
                    <CardTitle>Salary history</CardTitle>
                    <CardDescription>Each entry applies from its month until the next one.</CardDescription>
                  </div>
                  <Button size="sm" onClick={() => setRevisionEdit({ open: true, revision: null })}>
                    <Plus />
                    Record salary
                  </Button>
                </CardHeader>
                <CardContent>
                  <ul className="flex flex-col">
                    {[...revisions].reverse().map((r, i, list) => {
                      const prev = list[i + 1];
                      const change = prev
                        ? Math.round(((r.monthlyAmount - prev.monthlyAmount) / prev.monthlyAmount) * 1000) /
                          10
                        : null;
                      return (
                        <li
                          key={r.id}
                          className="group flex items-center gap-3 border-t border-border py-2.5 first:border-0"
                        >
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="font-medium">
                              <Money value={r.monthlyAmount} />{" "}
                              <span className="text-muted-foreground">/ month</span>
                            </span>
                            <span className="truncate text-xs text-muted-foreground">
                              from {monthLabel(r.effectiveMonth, true)}
                              {r.note ? ` · ${r.note}` : ""}
                            </span>
                          </div>
                          {change != null && (
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                                change >= 0
                                  ? "bg-status-live-bg text-status-live"
                                  : "bg-status-warn-bg text-status-warn",
                              )}
                            >
                              {change > 0 ? "+" : ""}
                              {change}%
                            </span>
                          )}
                          <RowActions
                            label={`salary from ${monthLabel(r.effectiveMonth)}`}
                            onEdit={() => setRevisionEdit({ open: true, revision: r })}
                            onDelete={() => setDeleting({ kind: "revision", item: r })}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
                  <div>
                    <CardTitle>Bonuses in {year}</CardTitle>
                    <CardDescription>Added on top of the month's salary.</CardDescription>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => addBonus()}>
                    <Plus />
                    Add bonus
                  </Button>
                </CardHeader>
                <CardContent>
                  {bonuses.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No bonuses this year.</p>
                  ) : (
                    <ul className="flex flex-col">
                      {bonuses.map((b) => (
                        <li
                          key={b.id}
                          className="group flex items-center gap-3 border-t border-border py-2.5 first:border-0"
                        >
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate font-medium">{b.note}</span>
                            <span className="text-xs text-muted-foreground">{monthLabel(b.month, true)}</span>
                          </div>
                          <Money value={b.amount} className="font-semibold" />
                          <RowActions
                            label={`bonus ${b.note}`}
                            onEdit={() => setBonusEdit({ open: true, bonus: b, month: b.month })}
                            onDelete={() => setDeleting({ kind: "bonus", item: b })}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}

        <RevisionDialog
          open={revisionEdit.open}
          onOpenChange={(open) => setRevisionEdit((s) => ({ ...s, open }))}
          revision={revisionEdit.revision}
          revisions={revisions}
          defaultMonth={defaultRevisionMonth}
        />
        <BonusDialog
          open={bonusEdit.open}
          onOpenChange={(open) => setBonusEdit((s) => ({ ...s, open }))}
          bonus={bonusEdit.bonus}
          defaultMonth={bonusEdit.month}
        />
        <LeaveDaysDialog
          open={leaveMonth != null}
          onOpenChange={(o) => !o && setLeaveMonth(null)}
          month={leaveMonth}
        />
        <ConfirmDialog
          open={deleting != null}
          onOpenChange={(o) => !o && setDeleting(null)}
          title={deleting?.kind === "bonus" ? "Delete this bonus?" : "Delete this salary entry?"}
          description={
            deleting?.kind === "bonus"
              ? `"${deleting.item.note}" in ${monthLabel(deleting.item.month, true)} will be removed.`
              : deleting
                ? `The salary from ${monthLabel(deleting.item.effectiveMonth, true)} will be removed; the entry before it applies instead.`
                : ""
          }
          confirmLabel="Delete"
          variant="destructive"
          confirming={deleteRevision.isPending || deleteBonus.isPending}
          onConfirm={() => {
            if (!deleting) return;
            const done = { onSuccess: () => setDeleting(null) };
            if (deleting.kind === "bonus") deleteBonus.mutate(deleting.item.id, done);
            else deleteRevision.mutate(deleting.item.id, done);
          }}
        />
      </div>
    </AmountsVisible.Provider>
  );
}

function RowActions({
  label,
  onEdit,
  onDelete,
}: {
  label: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <span className="flex shrink-0 gap-0.5 transition-opacity md:opacity-60 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
      <Button variant="ghost" size="icon" aria-label={`Edit ${label}`} title="Edit" onClick={onEdit}>
        <Pencil />
      </Button>
      <Button variant="ghost" size="icon" aria-label={`Delete ${label}`} title="Delete" onClick={onDelete}>
        <Trash2 />
      </Button>
    </span>
  );
}

function SalaryTable({
  months,
  onLeave,
  onBonus,
  thisMonth,
}: {
  months: SalaryMonth[];
  onLeave: (m: SalaryMonth) => void;
  onBonus: (month: string) => void;
  thisMonth: string;
}) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs font-medium text-muted-foreground">
            <th className="px-6 py-3">Month</th>
            <th className="hidden px-3 py-3 text-right md:table-cell">Salary rate</th>
            <th className="px-3 py-3">Leave</th>
            <th className="hidden px-3 py-3 text-right md:table-cell">Paid days</th>
            <th className="hidden px-3 py-3 text-right sm:table-cell">Salary</th>
            <th className="hidden px-3 py-3 text-right md:table-cell">Bonus</th>
            <th className="px-6 py-3 text-right">Total pay</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => {
            const none = m.monthlySalary == null;
            return (
              <tr
                key={m.month}
                className={cn(
                  "hover:bg-muted/50 group border-t border-border transition-colors",
                  m.month === thisMonth && "bg-primary-soft hover:bg-primary-soft",
                  m.expected && "text-muted-foreground",
                )}
              >
                <td className="whitespace-nowrap px-6 py-2.5">
                  <span className="font-semibold">{monthLabel(m.month)}</span>
                  {m.expected && <span className="ml-2 text-xs italic">expected</span>}
                </td>
                <td className="hidden px-3 py-2.5 text-right md:table-cell">
                  <Money value={m.monthlySalary} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  {none ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onLeave(m)}
                      className="inline-flex items-center gap-1.5 rounded-sm text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`Leave days for ${monthLabel(m.month, true)}: ${m.leaveDays}. Change`}
                      title={m.overrideNote ?? undefined}
                    >
                      <span className="tabular-nums">{m.leaveDays}</span>
                      {m.leaveSource && (
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-px text-[11px] font-medium",
                            m.leaveSource === "override"
                              ? "bg-primary-soft text-primary-ink"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          {m.leaveSource === "override" ? "entered" : "from attendance"}
                        </span>
                      )}
                      <Pencil
                        className="size-3 opacity-0 transition-opacity group-hover:opacity-60"
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums md:table-cell">
                  {none ? "—" : m.paidDays}
                </td>
                <td className="hidden px-3 py-2.5 text-right sm:table-cell">
                  <Money value={m.salary} />
                  {m.deduction ? (
                    <span className="block text-[11px] text-status-warn">
                      −<Money value={m.deduction} />
                    </span>
                  ) : null}
                </td>
                <td className="hidden px-3 py-2.5 text-right md:table-cell">
                  {m.bonusTotal ? (
                    <span title={m.bonuses.map((b) => `${b.note}: ${formatRupees(b.amount)}`).join("\n")}>
                      <Money value={m.bonusTotal} />
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onBonus(m.month)}
                      className="text-xs text-muted-foreground opacity-0 transition-opacity hover:underline focus:opacity-100 group-hover:opacity-100"
                      aria-label={`Add bonus in ${monthLabel(m.month, true)}`}
                    >
                      + bonus
                    </button>
                  )}
                </td>
                <td className="px-6 py-2.5 text-right font-semibold">
                  <Money value={m.totalPay} />
                  {m.bonusTotal ? (
                    <span className="block text-[11px] font-normal text-muted-foreground md:hidden">
                      incl. bonus <Money value={m.bonusTotal} />
                    </span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
