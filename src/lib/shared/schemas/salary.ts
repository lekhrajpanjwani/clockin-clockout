import { z } from "zod";
import { timezoneSchema } from "./attendance";

/** A month as "YYYY-MM-01" (the UI sends the 1st of the month). */
export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-01$/, "Use the 1st of the month (YYYY-MM-01)");

const amountSchema = z.coerce
  .number({ message: "Enter an amount" })
  .positive("Enter an amount greater than zero")
  .max(99_999_999.99, "That amount is too large")
  .refine((n) => Math.round(n * 100) === n * 100, "At most 2 decimal places");

const optionalNote = z.string().trim().max(200, "Keep the note under 200 characters").optional();

export const salaryYearQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  timezone: timezoneSchema.optional(),
});

export const salaryRevisionSchema = z.object({
  effectiveMonth: monthSchema,
  monthlyAmount: amountSchema,
  note: optionalNote,
});
export type SalaryRevisionInput = z.infer<typeof salaryRevisionSchema>;

export const salaryBonusSchema = z.object({
  month: monthSchema,
  amount: amountSchema,
  note: z.string().trim().min(1, "Add a short note").max(200, "Keep the note under 200 characters"),
});
export type SalaryBonusInput = z.infer<typeof salaryBonusSchema>;

export const leaveOverrideSchema = z.object({
  leaveDays: z.coerce
    .number({ message: "Enter the number of leave days" })
    .min(0, "Can't be negative")
    .max(31, "At most 31")
    .refine((n) => Number.isInteger(n * 2), "Use whole or half days (e.g. 1.5)"),
  note: optionalNote,
});
export type LeaveOverrideInput = z.infer<typeof leaveOverrideSchema>;
