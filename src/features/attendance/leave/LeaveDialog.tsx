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
import { Textarea } from "../../../components/ui/textarea";
import { useMarkLeave } from "../hooks/useLeave";
import { useLocalTimezone } from "../../../hooks/useLocalTimezone";
import { addDaysIso, localDateString } from "../../../lib/shared/time/attendance";
import { CORRECTION_WINDOW_DAYS } from "../../../lib/shared/aggregate/day";
import type { LeaveKind } from "../../../lib/shared/types/attendance";
import { ApiError } from "../../../services/httpClient";
import { cn } from "../../../utils/cn";

interface LeaveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-selected date; when given the date can't be changed. Defaults to today. */
  date?: string;
  /** Kinds that can be chosen. A day that already has work only allows "half". */
  kinds?: LeaveKind[];
}

const KIND_TEXT: Record<LeaveKind, { label: string; hint: string; description: string }> = {
  full: {
    label: "Full day",
    hint: "No work that day",
    description: "A full day off. You won't be able to clock in on that day unless you cancel it.",
  },
  half: {
    label: "Half day",
    hint: "You can still clock in",
    description:
      "Half a day off. You can still clock in for the part you work; the day counts as 0.5 leave days.",
  },
};

/** Mark leave with a reason: a full day (today or up to a year ahead) or a
 * half day (also up to 30 days back, and on a day that already has work). */
export function LeaveDialog({
  open,
  onOpenChange,
  date: fixedDate,
  kinds = ["full", "half"],
}: LeaveDialogProps) {
  const timezone = useLocalTimezone();
  const today = localDateString(new Date(), timezone);
  const [date, setDate] = useState(fixedDate ?? today);
  const [kind, setKind] = useState<LeaveKind>(kinds[0] ?? "full");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const mark = useMarkLeave();

  useEffect(() => {
    if (!open) return;
    setDate(fixedDate ?? today);
    setKind(kinds[0] ?? "full");
    setReason("");
    setTouched(false);
    mark.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when (re)opened
  }, [open, fixedDate]);

  const minDate = kind === "half" ? addDaysIso(today, -CORRECTION_WINDOW_DAYS) : today;
  const maxDate = addDaysIso(today, 365);
  const dateOk = date >= minDate && date <= maxDate;
  const reasonOk = reason.trim().length >= 3;

  const submit = () => {
    setTouched(true);
    if (!dateOk || !reasonOk) return;
    mark.mutate({ date, timezone, reason: reason.trim(), kind }, { onSuccess: () => onOpenChange(false) });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {kinds.length === 1 && kinds[0] === "half" ? "Mark half-day leave" : "Mark leave"}
          </DialogTitle>
          <DialogDescription>{KIND_TEXT[kind].description}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {kinds.length > 1 && (
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">Leave</legend>
              <div className="grid grid-cols-2 gap-2">
                {kinds.map((k) => (
                  <label
                    key={k}
                    className={cn(
                      "flex cursor-pointer flex-col gap-0.5 rounded-md border px-3 py-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                      kind === k ? "border-primary bg-primary-soft" : "border-input hover:bg-muted",
                    )}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold">
                      <input
                        type="radio"
                        name="leave-kind"
                        value={k}
                        checked={kind === k}
                        onChange={() => setKind(k)}
                        className="accent-[var(--primary)]"
                      />
                      {KIND_TEXT[k].label}
                    </span>
                    <span className="pl-5 text-xs text-muted-foreground">{KIND_TEXT[k].hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="flex flex-col gap-1">
            <Label htmlFor="leave-date">Date</Label>
            <Input
              id="leave-date"
              type="date"
              value={date}
              min={minDate}
              max={maxDate}
              disabled={Boolean(fixedDate)}
              onChange={(e) => setDate(e.target.value)}
              className="w-48"
            />
            {touched && !dateOk && (
              <span className="text-xs text-status-warn">
                {kind === "half"
                  ? `Pick a date from the last ${CORRECTION_WINDOW_DAYS} days up to a year ahead.`
                  : "Pick today or a date within the next year. For a past day, choose a half day."}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="leave-reason">Reason</Label>
            <Textarea
              id="leave-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Family function, doctor's appointment, personal day"
              maxLength={500}
            />
            {touched && !reasonOk && (
              <span className="text-xs text-status-warn">Please give a reason (at least 3 characters).</span>
            )}
          </div>
          {mark.error && (
            <p className="text-sm text-status-warn" role="alert">
              {mark.error instanceof ApiError ? mark.error.message : "Could not mark leave."}
            </p>
          )}
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mark.isPending}>
              {mark.isPending ? "Saving…" : kind === "half" ? "Mark half day" : "Mark leave"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
