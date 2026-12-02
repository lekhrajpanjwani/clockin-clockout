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
import { leaveOverrideSchema } from "../../../lib/shared/schemas/salary";
import type { SalaryMonth } from "../../../lib/shared/types/salary";
import { ApiError } from "../../../services/httpClient";
import { useClearLeaveOverride, useSetLeaveOverride } from "../hooks/useSalary";
import { dayCount, monthLabel } from "./format";

/** Enter a month's unpaid leave by hand (replaces the attendance count), or go back to attendance. */
export function LeaveDaysDialog({
  open,
  onOpenChange,
  month,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  month: SalaryMonth | null;
}) {
  const set = useSetLeaveOverride();
  const clear = useClearLeaveOverride();
  const [days, setDays] = useState("");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const overridden = month?.leaveSource === "override";

  useEffect(() => {
    if (!open || !month) return;
    setDays(String(month.leaveDays));
    setNote(month.overrideNote ?? "");
    setTouched(false);
    set.reset();
    clear.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when (re)opened
  }, [open, month?.month]);

  if (!month) return null;
  const parsed = leaveOverrideSchema.safeParse({ leaveDays: days, note: note || undefined });
  const tooMany = parsed.success && parsed.data.leaveDays > month.days;
  const error = set.error ?? clear.error;

  const submit = () => {
    setTouched(true);
    if (!parsed.success || tooMany) return;
    set.mutate({ month: month.month, input: parsed.data }, { onSuccess: () => onOpenChange(false) });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Leave days · {monthLabel(month.month, true)}</DialogTitle>
          <DialogDescription>
            Unpaid leave for the month. Attendance has{" "}
            <span className="font-semibold text-foreground">{dayCount(month.attendanceLeaveDays)}</span>;
            enter a different number if some leave wasn't marked in the app (e.g. before you started using
            it).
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
            <Label htmlFor="leave-days">Leave days</Label>
            <Input
              id="leave-days"
              inputMode="decimal"
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className="w-32"
            />
            {touched && (!parsed.success || tooMany) && (
              <span className="text-xs text-status-warn">
                {tooMany
                  ? `At most ${month.days} days in this month.`
                  : (parsed.error?.issues[0]?.message ?? "Enter a number")}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="leave-note">Note (optional)</Label>
            <Input
              id="leave-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Before I started tracking"
              maxLength={200}
            />
          </div>
          {error && (
            <p className="text-sm text-status-warn" role="alert">
              {error instanceof ApiError ? error.message : "Could not save the leave days."}
            </p>
          )}
          <DialogFooter className="mt-2 flex-wrap gap-2">
            {overridden && (
              <Button
                type="button"
                variant="ghost"
                className="sm:mr-auto"
                disabled={clear.isPending}
                onClick={() => clear.mutate(month.month, { onSuccess: () => onOpenChange(false) })}
              >
                Use attendance ({dayCount(month.attendanceLeaveDays)})
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={set.isPending}>
              {set.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
