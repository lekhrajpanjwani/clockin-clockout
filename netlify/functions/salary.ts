import type { Config } from "@netlify/functions";
import { verifyJwt } from "./_shared/auth";
import { getAdminClient } from "./_shared/supabaseAdmin";
import { errorResponse, jsonResponse, methodNotAllowed } from "./_shared/http";
import { parseQuery } from "./_shared/validate";
import { listBonuses, listLeaveDays, listLeaveOverrides, listRevisions } from "./_shared/salaryRepo";
import { salaryYearQuerySchema } from "../../src/lib/shared/schemas/salary";
import { toLeaveOverride, toSalaryBonus, toSalaryRevision } from "../../src/lib/shared/mappers/salary";
import { computeSalaryYear, monthOf } from "../../src/lib/shared/salary/calc";
import { localDateString } from "../../src/lib/shared/time/attendance";

/** GET /api/salary?year=2026[&timezone=Asia/Kolkata] — the year's 12 months
 * worked out (salary, unpaid leave, bonuses), every revision, and totals.
 * See docs/07-salary-plan.md for the rules. */
export default async (req: Request): Promise<Response> => {
  if (req.method !== "GET") return methodNotAllowed("GET");

  const auth = await verifyJwt(req);
  if (!auth.ok) return errorResponse(auth.code, auth.message, auth.status);
  const { userId } = auth;

  const parsed = parseQuery(new URL(req.url), salaryYearQuerySchema);
  if (!parsed.ok) return errorResponse("VALIDATION_ERROR", "Invalid query parameters.", 400, parsed.issues);
  const { year, timezone } = parsed.data;

  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const client = getAdminClient();

  try {
    const [revisions, bonuses, overrides, leaveDays] = await Promise.all([
      listRevisions(client, userId),
      listBonuses(client, userId, from, `${year}-12-01`),
      listLeaveOverrides(client, userId, from, `${year}-12-01`),
      listLeaveDays(client, userId, from, to),
    ]);

    const attendanceLeave: Record<string, number> = {};
    for (const d of leaveDays) {
      const m = monthOf(d.work_date);
      attendanceLeave[m] = (attendanceLeave[m] ?? 0) + (d.leave_kind === "half" ? 0.5 : 1);
    }

    const result = computeSalaryYear({
      year,
      todayIso: localDateString(new Date(), timezone ?? "UTC"),
      revisions: revisions.map(toSalaryRevision),
      bonuses: bonuses.map(toSalaryBonus),
      overrides: overrides.map(toLeaveOverride),
      attendanceLeave,
    });
    return jsonResponse(result, 200, { "Cache-Control": "no-store" });
  } catch (err) {
    console.error("salary failed", err instanceof Error ? err.message : err);
    return errorResponse("INTERNAL_ERROR", "Could not load the salary.", 500);
  }
};

export const config: Config = { path: "/api/salary" };
