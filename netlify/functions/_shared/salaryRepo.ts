import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  LeaveOverrideRow,
  SalaryBonusRow,
  SalaryRevisionRow,
} from "../../../src/lib/shared/types/salary";
import { rpc } from "./attendanceRepo";

/** Data access for the salary tables (migration 0005). Reads filter by user
 * (the admin client bypasses RLS); writes go through the sal_* functions. */

export async function listRevisions(client: SupabaseClient, userId: string): Promise<SalaryRevisionRow[]> {
  const { data, error } = await client
    .from("salary_revisions")
    .select("id, effective_month, monthly_amount, note")
    .eq("user_id", userId)
    .order("effective_month", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SalaryRevisionRow[];
}

export async function listBonuses(
  client: SupabaseClient,
  userId: string,
  from: string,
  to: string,
): Promise<SalaryBonusRow[]> {
  const { data, error } = await client
    .from("salary_bonuses")
    .select("id, month, amount, note")
    .eq("user_id", userId)
    .gte("month", from)
    .lte("month", to)
    .order("month", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SalaryBonusRow[];
}

export async function listLeaveOverrides(
  client: SupabaseClient,
  userId: string,
  from: string,
  to: string,
): Promise<LeaveOverrideRow[]> {
  const { data, error } = await client
    .from("salary_leave_overrides")
    .select("month, leave_days, note")
    .eq("user_id", userId)
    .gte("month", from)
    .lte("month", to);
  if (error) throw error;
  return (data ?? []) as LeaveOverrideRow[];
}

/** Leave days in a date range: only what's needed to count unpaid leave per month. */
export async function listLeaveDays(
  client: SupabaseClient,
  userId: string,
  from: string,
  to: string,
): Promise<{ work_date: string; leave_kind: "full" | "half" }[]> {
  const { data, error } = await client
    .from("attendance")
    .select("work_date, leave_kind")
    .eq("user_id", userId)
    .gte("work_date", from)
    .lte("work_date", to)
    .not("leave_kind", "is", null);
  if (error) throw error;
  return (data ?? []) as { work_date: string; leave_kind: "full" | "half" }[];
}

export const rpcAddRevision = (
  c: SupabaseClient,
  userId: string,
  month: string,
  amount: number,
  note?: string,
) =>
  rpc<SalaryRevisionRow>(c, "sal_add_revision", {
    p_user_id: userId,
    p_effective_month: month,
    p_monthly_amount: amount,
    p_note: note ?? null,
  });

export const rpcUpdateRevision = (
  c: SupabaseClient,
  userId: string,
  id: string,
  month: string,
  amount: number,
  note?: string,
) =>
  rpc<SalaryRevisionRow>(c, "sal_update_revision", {
    p_user_id: userId,
    p_id: id,
    p_effective_month: month,
    p_monthly_amount: amount,
    p_note: note ?? null,
  });

export const rpcDeleteRevision = (c: SupabaseClient, userId: string, id: string) =>
  rpc<null>(c, "sal_delete_revision", { p_user_id: userId, p_id: id });

export const rpcAddBonus = (c: SupabaseClient, userId: string, month: string, amount: number, note: string) =>
  rpc<SalaryBonusRow>(c, "sal_add_bonus", {
    p_user_id: userId,
    p_month: month,
    p_amount: amount,
    p_note: note,
  });

export const rpcUpdateBonus = (
  c: SupabaseClient,
  userId: string,
  id: string,
  month: string,
  amount: number,
  note: string,
) =>
  rpc<SalaryBonusRow>(c, "sal_update_bonus", {
    p_user_id: userId,
    p_id: id,
    p_month: month,
    p_amount: amount,
    p_note: note,
  });

export const rpcDeleteBonus = (c: SupabaseClient, userId: string, id: string) =>
  rpc<null>(c, "sal_delete_bonus", { p_user_id: userId, p_id: id });

export const rpcSetLeaveOverride = (
  c: SupabaseClient,
  userId: string,
  month: string,
  leaveDays: number,
  note?: string,
) =>
  rpc<LeaveOverrideRow>(c, "sal_set_leave_override", {
    p_user_id: userId,
    p_month: month,
    p_leave_days: leaveDays,
    p_note: note ?? null,
  });

export const rpcClearLeaveOverride = (c: SupabaseClient, userId: string, month: string) =>
  rpc<null>(c, "sal_clear_leave_override", { p_user_id: userId, p_month: month });
