/** "2026-01-01" → "Jan 2026" (or "January 2026" with long). */
export function monthLabel(month: string, long = false): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, {
    month: long ? "long" : "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "<input type=month>" value "2026-01" ⇄ "2026-01-01". */
export const toMonthInput = (month: string) => month.slice(0, 7);
export const fromMonthInput = (value: string) => (/^\d{4}-\d{2}$/.test(value) ? `${value}-01` : "");

/** 1 → "1 day", 1.5 → "1.5 days", 0 → "0 days". */
export const dayCount = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
