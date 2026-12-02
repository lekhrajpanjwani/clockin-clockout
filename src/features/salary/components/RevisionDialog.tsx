import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { revisionFor, formatRupees } from "../../../lib/shared/salary/calc";
import { salaryRevisionSchema } from "../../../lib/shared/schemas/salary";
import type { SalaryRevision } from "../../../lib/shared/types/salary";
import { ApiError } from "../../../services/httpClient";
import { useSaveRevision } from "../hooks/useSalary";
import { fromMonthInput, monthLabel, toMonthInput } from "./format";

interface RevisionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit this entry; otherwise record a new one. */
  revision?: SalaryRevision | null;
  revisions: SalaryRevision[];
  /** Pre-filled month for a new entry. */
  defaultMonth: string;
}

/** "₹X per month from <month>" — as a new amount, or as a % raise on the
 * salary in force just before that month. */
export function RevisionDialog({
  open,
  onOpenChange,
  revision,
  revisions,
  defaultMonth,
}: RevisionDialogProps) {
  const save = useSaveRevision();
  const [month, setMonth] = useState("");
  const [amount, setAmount] = useState("");
  const [percent, setPercent] = useState("");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMonth(toMonthInput(revision?.effectiveMonth ?? defaultMonth));
    setAmount(revision ? String(revision.monthlyAmount) : "");
    setPercent("");
    setNote(revision?.note ?? "");
    setTouched(false);
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when (re)opened
  }, [open, revision?.id]);

  const effectiveMonth = fromMonthInput(month);
  const previous = effectiveMonth
    ? revisionFor(
        revisions.filter((r) => r.id !== revision?.id && r.effectiveMonth < effectiveMonth),
        effectiveMonth,
      )
    : null;

  const onPercent = (value: string) => {
    setPercent(value);
    const p = Number(value);
    if (previous && value !== "" && Number.isFinite(p)) {
      setAmount(String(Math.round(previous.monthlyAmount * (1 + p / 100))));
    }
  };

  const parsed = salaryRevisionSchema.safeParse({
    effectiveMonth,
    monthlyAmount: amount,
    note: note || undefined,
  });
  const issue = (path: string) =>
    touched && !parsed.success ? parsed.error.issues.find((i) => i.path[0] === path)?.message : undefined;

  const change =
    previous && Number(amount) > 0
      ? Math.round(((Number(amount) - previous.monthlyAmount) / previous.monthlyAmount) * 1000) / 10
      : null;

  const submit = () => {
    setTouched(true);
    if (!parsed.success) return;
    save.mutate({ id: revision?.id, input: parsed.data }, { onSuccess: () => onOpenChange(false) });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{revision ? "Edit monthly salary" : "Record monthly salary"}</DialogTitle>
          <DialogDescription>
            The monthly salary from a month onwards — usually decided each January. It applies until the next
            entry.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="rev-month">From month</Label>
            <Input
              id="rev-month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-48"
            />
            {issue("effectiveMonth") && <span className="text-xs text-status-warn">Pick a month.</span>}
          </div>
          <div className="grid grid-cols-[1fr_auto] items-end gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="rev-amount">Monthly salary (₹)</Label>
              <Input
                id="rev-amount"
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setPercent("");
                }}
                placeholder="27500"
              />
            </div>
            {previous && (
              <div className="flex w-28 flex-col gap-1">
                <Label htmlFor="rev-percent">or raise %</Label>
                <Input
                  id="rev-percent"
                  inputMode="decimal"
                  value={percent}
                  onChange={(e) => onPercent(e.target.value)}
                  placeholder="10"
                />
              </div>
            )}
          </div>
          {issue("monthlyAmount") && (
            <span className="-mt-3 text-xs text-status-warn">{issue("monthlyAmount")}</span>
          )}
          {previous && (
            <p className="-mt-2 text-xs text-muted-foreground">
              Before this: {formatRupees(previous.monthlyAmount)} from {monthLabel(previous.effectiveMonth)}
              {change != null && (
                <>
                  {" "}
                  · change{" "}
                  <span className="font-semibold text-foreground">
                    {change > 0 ? "+" : ""}
                    {change}%
                  </span>
                </>
              )}
            </p>
          )}
          <div className="flex flex-col gap-1">
            <Label htmlFor="rev-note">Note (optional)</Label>
            <Input
              id="rev-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Annual revision"
              maxLength={200}
            />
          </div>
          {save.error && (
            <p className="text-sm text-status-warn" role="alert">
              {save.error instanceof ApiError ? save.error.message : "Could not save the salary."}
            </p>
          )}
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save salary"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
