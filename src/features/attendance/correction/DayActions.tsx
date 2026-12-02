import { useState } from "react";
import { History, Pencil, Plus, Umbrella } from "lucide-react";
import { Button } from "../../../components/ui/button";
import type { AttendanceRecord, LeaveKind } from "../../../lib/shared/types/attendance";
import { addDaysIso } from "../../../lib/shared/time/attendance";
import { CORRECTION_WINDOW_DAYS } from "../../../lib/shared/aggregate/day";
import { CorrectionDialog } from "./CorrectionDialog";
import { AuditDialog } from "./AuditDialog";
import { LeaveDialog } from "../leave/LeaveDialog";
import { CancelLeaveButton } from "../leave/CancelLeaveButton";

interface DayActionsProps {
  date: string;
  record: AttendanceRecord | null;
  todayIso: string;
}

/** Row actions: Correct / Add (within the correction window), Mark leave
 * (full day: today and future days without attendance; half day: also past
 * days in the correction window and days that already have work), Cancel
 * leave, Change history. */
export function DayActions({ date, record, todayIso }: DayActionsProps) {
  const [editing, setEditing] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const inWindow = date <= todayIso && date >= addDaysIso(todayIso, -CORRECTION_WINDOW_DAYS);
  const active = record?.status === "working" || record?.status === "on_break";
  const fullLeave = record?.leaveKind === "full";
  const hasWork = Boolean(record && record.status !== "leave");
  const canEdit = inWindow && !active && !fullLeave;
  const editTitle = !inWindow
    ? `Only the last ${CORRECTION_WINDOW_DAYS} days can be corrected`
    : active
      ? "Clock out first"
      : fullLeave
        ? "Leave day"
        : undefined;

  const notTooFar = date <= addDaysIso(todayIso, 365);
  const canMarkFull = !record && date >= todayIso && notTooFar;
  const canMarkHalf =
    !record?.leaveKind && date >= addDaysIso(todayIso, -CORRECTION_WINDOW_DAYS) && notTooFar;
  const leaveKinds: LeaveKind[] = canMarkFull ? ["full", "half"] : ["half"];
  const canCancelLeave = Boolean(record?.leaveKind) && date >= addDaysIso(todayIso, -CORRECTION_WINDOW_DAYS);

  if (!record && !inWindow && !canMarkFull) return null;

  return (
    <div className="flex items-center justify-end gap-1">
      {(record || inWindow) && !fullLeave && (
        <Button
          variant={record?.needsReview ? "outline" : "ghost"}
          size="sm"
          onClick={() => setEditing(true)}
          disabled={!canEdit}
          title={editTitle}
          aria-label={`${hasWork ? "Correct" : "Add attendance for"} ${date}`}
        >
          {hasWork ? <Pencil /> : <Plus />}
          <span className="hidden sm:inline">{hasWork ? "Correct" : "Add"}</span>
        </Button>
      )}
      {(canMarkFull || canMarkHalf) && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setLeaving(true)}
          aria-label={`${canMarkFull ? "Mark leave" : "Mark half-day leave"} on ${date}`}
          title={canMarkFull ? "Mark leave" : "Mark half-day leave"}
        >
          <Umbrella />
          <span className="hidden sm:inline">{canMarkFull ? "Leave" : "Half day"}</span>
        </Button>
      )}
      {canCancelLeave && (
        <CancelLeaveButton date={date} keepsWork={hasWork} variant="ghost" size="sm" compact />
      )}
      {record && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setAuditing(true)}
          aria-label={`Change history for ${date}`}
          title="Change history"
        >
          <History />
        </Button>
      )}
      {editing && <CorrectionDialog date={date} open={editing} onOpenChange={setEditing} />}
      {auditing && <AuditDialog date={date} open={auditing} onOpenChange={setAuditing} />}
      {leaving && <LeaveDialog date={date} kinds={leaveKinds} open={leaving} onOpenChange={setLeaving} />}
    </div>
  );
}
