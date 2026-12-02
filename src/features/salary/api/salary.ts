import { apiFetch } from "../../../services/httpClient";
import type {
  LeaveOverrideInput,
  SalaryBonusInput,
  SalaryRevisionInput,
} from "../../../lib/shared/schemas/salary";
import type {
  LeaveOverride,
  SalaryBonus,
  SalaryRevision,
  SalaryYear,
} from "../../../lib/shared/types/salary";

export const getSalaryYear = (year: number, timezone: string) =>
  apiFetch<SalaryYear>(`/salary?year=${year}&timezone=${encodeURIComponent(timezone)}`);

export const addRevision = (input: SalaryRevisionInput) =>
  apiFetch<SalaryRevision>("/salary/revisions", { method: "POST", body: JSON.stringify(input) });
export const updateRevision = (id: string, input: SalaryRevisionInput) =>
  apiFetch<SalaryRevision>(`/salary/revisions/${id}`, { method: "PUT", body: JSON.stringify(input) });
export const deleteRevision = (id: string) =>
  apiFetch<{ deleted: string }>(`/salary/revisions/${id}`, { method: "DELETE" });

export const addBonus = (input: SalaryBonusInput) =>
  apiFetch<SalaryBonus>("/salary/bonuses", { method: "POST", body: JSON.stringify(input) });
export const updateBonus = (id: string, input: SalaryBonusInput) =>
  apiFetch<SalaryBonus>(`/salary/bonuses/${id}`, { method: "PUT", body: JSON.stringify(input) });
export const deleteBonus = (id: string) =>
  apiFetch<{ deleted: string }>(`/salary/bonuses/${id}`, { method: "DELETE" });

export const setLeaveOverride = (month: string, input: LeaveOverrideInput) =>
  apiFetch<LeaveOverride>(`/salary/leave/${month}`, { method: "PUT", body: JSON.stringify(input) });
export const clearLeaveOverride = (month: string) =>
  apiFetch<{ cleared: string }>(`/salary/leave/${month}`, { method: "DELETE" });
