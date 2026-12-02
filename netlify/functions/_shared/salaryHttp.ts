import { verifyJwt } from "./auth";
import { checkRateLimit } from "./rateLimit";
import { errorResponse } from "./http";
import { DbError, dbErrorResponse } from "./dbErrors";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** The `:id` after `/api/salary/<kind>/`, or null for the collection URL. */
export function idFromPath(url: string, kind: "revisions" | "bonuses"): string | null | undefined {
  const path = new URL(url).pathname.replace(/\/$/, "");
  if (path === `/api/salary/${kind}`) return null;
  const m = new RegExp(`^/api/salary/${kind}/(${UUID})$`, "i").exec(path);
  return m ? m[1]!.toLowerCase() : undefined; // undefined = malformed
}

/** The `YYYY-MM-01` after `/api/salary/leave/`. */
export function monthFromPath(url: string): string | null {
  const m = /^\/api\/salary\/leave\/(\d{4}-(0[1-9]|1[0-2])-01)\/?$/.exec(new URL(url).pathname);
  return m ? m[1]! : null;
}

/** Auth + per-user rate limit + DB error mapping for the salary write endpoints. */
export async function salaryWrite(
  req: Request,
  label: string,
  fn: (userId: string) => Promise<Response>,
): Promise<Response> {
  const auth = await verifyJwt(req);
  if (!auth.ok) return errorResponse(auth.code, auth.message, auth.status);
  if (!(await checkRateLimit(`salary:${auth.userId}`, 30, 60))) {
    return errorResponse("RATE_LIMITED", "Too many requests. Try again shortly.", 429, undefined, {
      "Retry-After": "60",
    });
  }
  try {
    return await fn(auth.userId);
  } catch (err) {
    const mapped = err instanceof DbError ? dbErrorResponse(err.pg) : null;
    if (mapped) return mapped;
    // Never log amounts: only the operation and the error.
    console.error(`${label} failed`, err instanceof Error ? err.message : err);
    return errorResponse("INTERNAL_ERROR", "Could not save the change.", 500);
  }
}
