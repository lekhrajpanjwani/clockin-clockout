import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { USER_A, USER_B, call, createDb, errorCode } from "./db";

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.exec("truncate public.salary_revisions, public.salary_bonuses, public.salary_leave_overrides");
});

interface Revision {
  id: string;
  user_id: string;
  effective_month: string;
  monthly_amount: string;
  note: string | null;
}
interface Bonus {
  id: string;
  month: string;
  amount: string;
  note: string;
}
interface Override {
  month: string;
  leave_days: string;
  note: string | null;
}

const addRevision = (month: string, amount: number | string, note: string | null = null, user = USER_A) =>
  call<Revision>(db, "to_jsonb(public.sal_add_revision($1, $2, $3, $4))", [user, month, amount, note]);
const updateRevision = (id: string, month: string, amount: number, user = USER_A) =>
  call<Revision>(db, "to_jsonb(public.sal_update_revision($1, $2, $3, $4, null))", [user, id, month, amount]);
const deleteRevision = (id: string, user = USER_A) =>
  call(db, "public.sal_delete_revision($1, $2)", [user, id]);
const addBonus = (month: string, amount: number, note: string | null, user = USER_A) =>
  call<Bonus>(db, "to_jsonb(public.sal_add_bonus($1, $2, $3, $4))", [user, month, amount, note]);
const updateBonus = (id: string, month: string, amount: number, note: string, user = USER_A) =>
  call<Bonus>(db, "to_jsonb(public.sal_update_bonus($1, $2, $3, $4, $5))", [user, id, month, amount, note]);
const deleteBonus = (id: string, user = USER_A) => call(db, "public.sal_delete_bonus($1, $2)", [user, id]);
const setOverride = (month: string, days: number, note: string | null = null, user = USER_A) =>
  call<Override>(db, "to_jsonb(public.sal_set_leave_override($1, $2, $3, $4))", [user, month, days, note]);
const clearOverride = (month: string, user = USER_A) =>
  call(db, "public.sal_clear_leave_override($1, $2)", [user, month]);

describe("salary revisions", () => {
  it("records a monthly salary from a month, one per month", async () => {
    const r = await addRevision("2026-01-01", 27500, "  Annual revision  ");
    expect(r).toMatchObject({ effective_month: "2026-01-01", note: "Annual revision" });
    expect(Number(r.monthly_amount)).toBe(27500);
    expect(await errorCode(addRevision("2026-01-01", 30000))).toBe("SALARY_MONTH_TAKEN");
    // another user can use the same month
    await addRevision("2026-01-01", 40000, null, USER_B);
  });

  it("validates the month and the amount", async () => {
    expect(await errorCode(addRevision("2026-01-15", 27500))).toBe("INVALID_MONTH");
    expect(await errorCode(addRevision("2026-01-01", 0))).toBe("INVALID_AMOUNT");
    expect(await errorCode(addRevision("2026-01-01", -5))).toBe("INVALID_AMOUNT");
    expect(await errorCode(addRevision("2026-01-01", "100.555"))).toBe("INVALID_AMOUNT");
    expect(await errorCode(addRevision("2026-01-01", 27500, "x".repeat(201)))).toBe("NOTE_TOO_LONG");
  });

  it("edits and deletes only the user's own entries", async () => {
    const a = await addRevision("2026-01-01", 27500);
    await addRevision("2025-01-01", 25000);
    const moved = await updateRevision(a.id, "2026-02-01", 28000);
    expect(moved).toMatchObject({ effective_month: "2026-02-01" });
    expect(await errorCode(updateRevision(a.id, "2025-01-01", 28000))).toBe("SALARY_MONTH_TAKEN");
    expect(await errorCode(updateRevision(a.id, "2026-03-01", 1, USER_B))).toBe("NOT_FOUND");
    expect(await errorCode(deleteRevision(a.id, USER_B))).toBe("NOT_FOUND");
    await deleteRevision(a.id);
    expect(await errorCode(deleteRevision(a.id))).toBe("NOT_FOUND");
  });
});

describe("bonuses", () => {
  it("adds several bonuses to a month; a note is required", async () => {
    await addBonus("2026-11-01", 30000, "Diwali bonus");
    await addBonus("2026-11-01", 5000, "Spot award");
    const rows = await db.query("select 1 from public.salary_bonuses where month = '2026-11-01'");
    expect(rows.rows).toHaveLength(2);
    expect(await errorCode(addBonus("2026-11-01", 100, "  "))).toBe("NOTE_REQUIRED");
    expect(await errorCode(addBonus("2026-11-01", 0, "x"))).toBe("INVALID_AMOUNT");
  });

  it("edits and deletes only the user's own bonuses", async () => {
    const b = await addBonus("2026-11-01", 30000, "Diwali bonus");
    const edited = await updateBonus(b.id, "2026-10-01", 31000, "Diwali bonus (Oct)");
    expect(edited).toMatchObject({ month: "2026-10-01", note: "Diwali bonus (Oct)" });
    expect(await errorCode(deleteBonus(b.id, USER_B))).toBe("NOT_FOUND");
    await deleteBonus(b.id);
  });
});

describe("leave overrides", () => {
  it("sets, replaces and clears a month's leave count", async () => {
    const o = await setOverride("2026-11-01", 2, "1 day not marked in the app");
    expect(Number(o.leave_days)).toBe(2);
    const replaced = await setOverride("2026-11-01", 1.5);
    expect(Number(replaced.leave_days)).toBe(1.5);
    await clearOverride("2026-11-01");
    expect(await errorCode(clearOverride("2026-11-01"))).toBe("NOT_FOUND");
  });

  it("allows 0 to the days in the month, in steps of 0.5", async () => {
    await setOverride("2026-02-01", 28);
    expect(await errorCode(setOverride("2026-02-01", 29))).toBe("INVALID_LEAVE_DAYS");
    expect(await errorCode(setOverride("2026-01-01", 1.25))).toBe("INVALID_LEAVE_DAYS");
    expect(await errorCode(setOverride("2026-01-01", -1))).toBe("INVALID_LEAVE_DAYS");
    await setOverride("2026-01-01", 0);
  });
});

describe("security", () => {
  async function asUser<T>(role: "authenticated" | "anon", sub: string | null, fn: () => Promise<T>) {
    await db.exec(`set role ${role}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [sub ?? ""]);
    try {
      return await fn();
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', '', false)");
    }
  }

  it("browser roles can read only their own rows", async () => {
    await addRevision("2026-01-01", 27500);
    await addRevision("2026-01-01", 40000, null, USER_B);
    await addBonus("2026-11-01", 30000, "Diwali bonus");
    const rows = await asUser("authenticated", USER_A, () =>
      db.query<{ monthly_amount: string }>("select monthly_amount from public.salary_revisions"),
    );
    expect(rows.rows.map((r) => Number(r.monthly_amount))).toEqual([27500]);
    const asB = await asUser("authenticated", USER_B, () => db.query("select 1 from public.salary_bonuses"));
    expect(asB.rows).toHaveLength(0);
    const anon = await asUser("anon", null, () => db.query("select 1 from public.salary_revisions"));
    expect(anon.rows).toHaveLength(0);
  });

  it("browser roles cannot write directly or call the write functions", async () => {
    for (const sql of [
      `insert into public.salary_revisions (user_id, effective_month, monthly_amount) values ('${USER_A}', '2026-03-01', 1)`,
      `insert into public.salary_bonuses (user_id, month, amount, note) values ('${USER_A}', '2026-03-01', 1, 'x')`,
      `insert into public.salary_leave_overrides (user_id, month, leave_days) values ('${USER_A}', '2026-03-01', 1)`,
      `select public.sal_add_revision('${USER_A}', '2026-03-01', 1, null)`,
      `select public.sal_add_bonus('${USER_A}', '2026-03-01', 1, 'x')`,
      `select public.sal_set_leave_override('${USER_A}', '2026-03-01', 1, null)`,
    ]) {
      expect(await errorCode(asUser("authenticated", USER_A, () => db.query(sql)))).toMatch(
        /permission denied/,
      );
      expect(await errorCode(asUser("anon", null, () => db.query(sql)))).toMatch(/permission denied/);
    }
  });

  it("table constraints hold even for direct writes", async () => {
    await expect(
      db.query(
        `insert into public.salary_leave_overrides (user_id, month, leave_days) values ('${USER_A}', '2026-02-01', 29)`,
      ),
    ).rejects.toThrow(/salary_leave_overrides_days_valid/);
    await expect(
      db.query(
        `insert into public.salary_revisions (user_id, effective_month, monthly_amount) values ('${USER_A}', '2026-02-10', 5)`,
      ),
    ).rejects.toThrow(/salary_revisions_month_valid/);
  });
});
