import { useContext } from "react";
import { AmountsVisible } from "./amountsVisible";
import { formatRupees } from "../../../lib/shared/salary/calc";
import { cn } from "../../../utils/cn";

/** A rupee amount, masked as "₹ ••••" while amounts are hidden. */
export function Money({ value, className }: { value: number | null; className?: string }) {
  const visible = useContext(AmountsVisible);
  if (value == null) return <span className={cn("text-muted-foreground", className)}>—</span>;
  return (
    <span className={cn("tabular-nums", className)} aria-label={visible ? undefined : "Amount hidden"}>
      {visible ? formatRupees(value) : "₹ ••••"}
    </span>
  );
}
