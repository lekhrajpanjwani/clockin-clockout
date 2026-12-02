import type { AttendanceRecord } from "../../../lib/shared/types/attendance";
import type { BadgeStatus } from "./StatusBadge";

/** The main badge for a recorded day. A half-day leave day without work reads
 * "Half-day leave"; with work it keeps its status (see `hasHalfDayTag`). */
export function dayBadge(r: Pick<AttendanceRecord, "status" | "leaveKind">): BadgeStatus {
  if (r.status === "leave") return r.leaveKind === "half" ? "half_leave" : "leave";
  return r.status;
}

/** A worked day that also has half-day leave gets a second, "Half-day leave" tag. */
export function hasHalfDayTag(r: Pick<AttendanceRecord, "status" | "leaveKind">): boolean {
  return r.leaveKind === "half" && r.status !== "leave";
}
