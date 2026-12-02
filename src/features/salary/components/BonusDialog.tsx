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
import { salaryBonusSchema } from "../../../lib/shared/schemas/salary";
import type { SalaryBonus } from "../../../lib/shared/types/salary";
import { ApiError } from "../../../services/httpClient";
import { useSaveBonus } from "../hooks/useSalary";
import { fromMonthInput, toMonthInput } from "./format";

interface BonusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bonus?: SalaryBonus | null;
  defaultMonth: string;
}

/** A one-off amount added to a month's pay (Diwali, performance, …). */
export function BonusDialog({ open, onOpenChange, bonus, defaultMonth }: BonusDialogProps) {
  const save = useSaveBonus();
  const [month, setMonth] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMonth(toMonthInput(bonus?.month ?? defaultMonth));
    setAmount(bonus ? String(bonus.amount) : "");
    setNote(bonus?.note ?? "");
    setTouched(false);
    save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when (re)opened
  }, [open, bonus?.id]);

  const parsed = salaryBonusSchema.safeParse({ month: fromMonthInput(month), amount, note });
  const issue = (path: string) =>
    touched && !parsed.success ? parsed.error.issues.find((i) => i.path[0] === path)?.message : undefined;

  const submit = () => {
    setTouched(true);
    if (!parsed.success) return;
    save.mutate({ id: bonus?.id, input: parsed.data }, { onSuccess: () => onOpenChange(false) });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{bonus ? "Edit bonus" : "Add bonus"}</DialogTitle>
          <DialogDescription>Added on top of that month's salary. Leave doesn't reduce it.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="bonus-month">Month</Label>
              <Input id="bonus-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
              {issue("month") && <span className="text-xs text-status-warn">Pick a month.</span>}
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="bonus-amount">Amount (₹)</Label>
              <Input
                id="bonus-amount"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="30000"
              />
              {issue("amount") && <span className="text-xs text-status-warn">{issue("amount")}</span>}
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="bonus-note">What for</Label>
            <Input
              id="bonus-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Diwali bonus"
              maxLength={200}
            />
            {issue("note") && <span className="text-xs text-status-warn">{issue("note")}</span>}
          </div>
          {save.error && (
            <p className="text-sm text-status-warn" role="alert">
              {save.error instanceof ApiError ? save.error.message : "Could not save the bonus."}
            </p>
          )}
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save bonus"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
