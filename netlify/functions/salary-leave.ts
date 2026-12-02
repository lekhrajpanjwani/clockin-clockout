import type { Config } from "@netlify/functions";
import { getAdminClient } from "./_shared/supabaseAdmin";
import { errorResponse, jsonResponse, methodNotAllowed } from "./_shared/http";
import { parseJsonBody } from "./_shared/validate";
import { monthFromPath, salaryWrite } from "./_shared/salaryHttp";
import { rpcClearLeaveOverride, rpcSetLeaveOverride } from "./_shared/salaryRepo";
import { leaveOverrideSchema } from "../../src/lib/shared/schemas/salary";
import { toLeaveOverride } from "../../src/lib/shared/mappers/salary";

/** A month's unpaid-leave count, replacing what attendance says.
 *   PUT    /api/salary/leave/YYYY-MM-01   { leaveDays, note? }
 *   DELETE /api/salary/leave/YYYY-MM-01   (back to attendance) */
export default async (req: Request): Promise<Response> => {
  if (req.method !== "PUT" && req.method !== "DELETE") return methodNotAllowed("PUT, DELETE");
  const month = monthFromPath(req.url);
  if (!month) return errorResponse("VALIDATION_ERROR", "Expected /api/salary/leave/YYYY-MM-01.", 400);

  return salaryWrite(req, "salary-leave", async (userId) => {
    const client = getAdminClient();
    if (req.method === "DELETE") {
      await rpcClearLeaveOverride(client, userId, month);
      return jsonResponse({ cleared: month }, 200);
    }
    const parsed = await parseJsonBody(req, leaveOverrideSchema);
    if (!parsed.ok) return errorResponse("VALIDATION_ERROR", "Invalid leave days.", 400, parsed.issues);
    const row = await rpcSetLeaveOverride(client, userId, month, parsed.data.leaveDays, parsed.data.note);
    return jsonResponse(toLeaveOverride(row), 200);
  });
};

export const config: Config = { path: "/api/salary/leave/:month" };
