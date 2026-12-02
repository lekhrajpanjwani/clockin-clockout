import type { Config } from "@netlify/functions";
import { getAdminClient } from "./_shared/supabaseAdmin";
import { errorResponse, jsonResponse, methodNotAllowed } from "./_shared/http";
import { parseJsonBody } from "./_shared/validate";
import { idFromPath, salaryWrite } from "./_shared/salaryHttp";
import { rpcAddBonus, rpcDeleteBonus, rpcUpdateBonus } from "./_shared/salaryRepo";
import { salaryBonusSchema } from "../../src/lib/shared/schemas/salary";
import { toSalaryBonus } from "../../src/lib/shared/mappers/salary";

/** Bonuses added to a month.
 *   POST   /api/salary/bonuses       { month, amount, note }
 *   PUT    /api/salary/bonuses/:id   same body
 *   DELETE /api/salary/bonuses/:id */
export default async (req: Request): Promise<Response> => {
  const id = idFromPath(req.url, "bonuses");
  if (id === undefined) return errorResponse("NOT_FOUND", "Unknown bonus.", 404);
  if (id === null && req.method !== "POST") return methodNotAllowed("POST");
  if (id !== null && req.method !== "PUT" && req.method !== "DELETE") return methodNotAllowed("PUT, DELETE");

  return salaryWrite(req, "salary-bonuses", async (userId) => {
    const client = getAdminClient();
    if (req.method === "DELETE") {
      await rpcDeleteBonus(client, userId, id!);
      return jsonResponse({ deleted: id }, 200);
    }
    const parsed = await parseJsonBody(req, salaryBonusSchema);
    if (!parsed.ok) return errorResponse("VALIDATION_ERROR", "Invalid bonus.", 400, parsed.issues);
    const { month, amount, note } = parsed.data;
    const row =
      id === null
        ? await rpcAddBonus(client, userId, month, amount, note)
        : await rpcUpdateBonus(client, userId, id, month, amount, note);
    return jsonResponse(toSalaryBonus(row), id === null ? 201 : 200);
  });
};

export const config: Config = { path: ["/api/salary/bonuses", "/api/salary/bonuses/:id"] };
