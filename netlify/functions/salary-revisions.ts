import type { Config } from "@netlify/functions";
import { getAdminClient } from "./_shared/supabaseAdmin";
import { errorResponse, jsonResponse, methodNotAllowed } from "./_shared/http";
import { parseJsonBody } from "./_shared/validate";
import { idFromPath, salaryWrite } from "./_shared/salaryHttp";
import { rpcAddRevision, rpcDeleteRevision, rpcUpdateRevision } from "./_shared/salaryRepo";
import { salaryRevisionSchema } from "../../src/lib/shared/schemas/salary";
import { toSalaryRevision } from "../../src/lib/shared/mappers/salary";

/** Monthly salary revisions ("₹X per month from <month>").
 *   POST   /api/salary/revisions       { effectiveMonth, monthlyAmount, note? }
 *   PUT    /api/salary/revisions/:id   same body
 *   DELETE /api/salary/revisions/:id */
export default async (req: Request): Promise<Response> => {
  const id = idFromPath(req.url, "revisions");
  if (id === undefined) return errorResponse("NOT_FOUND", "Unknown salary entry.", 404);
  if (id === null && req.method !== "POST") return methodNotAllowed("POST");
  if (id !== null && req.method !== "PUT" && req.method !== "DELETE") return methodNotAllowed("PUT, DELETE");

  return salaryWrite(req, "salary-revisions", async (userId) => {
    const client = getAdminClient();
    if (req.method === "DELETE") {
      await rpcDeleteRevision(client, userId, id!);
      return jsonResponse({ deleted: id }, 200);
    }
    const parsed = await parseJsonBody(req, salaryRevisionSchema);
    if (!parsed.ok) return errorResponse("VALIDATION_ERROR", "Invalid salary entry.", 400, parsed.issues);
    const { effectiveMonth, monthlyAmount, note } = parsed.data;
    const row =
      id === null
        ? await rpcAddRevision(client, userId, effectiveMonth, monthlyAmount, note)
        : await rpcUpdateRevision(client, userId, id, effectiveMonth, monthlyAmount, note);
    return jsonResponse(toSalaryRevision(row), id === null ? 201 : 200);
  });
};

export const config: Config = { path: ["/api/salary/revisions", "/api/salary/revisions/:id"] };
