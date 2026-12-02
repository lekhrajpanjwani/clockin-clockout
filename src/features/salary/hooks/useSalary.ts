import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { QUERY_KEYS } from "../../../constants/queryKeys";
import { useLocalTimezone } from "../../../hooks/useLocalTimezone";
import type {
  LeaveOverrideInput,
  SalaryBonusInput,
  SalaryRevisionInput,
} from "../../../lib/shared/schemas/salary";
import { ApiError } from "../../../services/httpClient";
import * as api from "../api/salary";

export function useSalaryYear(year: number) {
  const timezone = useLocalTimezone();
  return useQuery({
    queryKey: QUERY_KEYS.salary(year),
    queryFn: () => api.getSalaryYear(year, timezone),
  });
}

/** Saves, then refreshes every salary year. Errors are shown by the caller
 * (inside the dialog) unless `toastOnError` is set. */
function useSalaryMutation<V>(fn: (v: V) => Promise<unknown>, success: string, toastOnError = false) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      toast.success(success);
      queryClient.invalidateQueries({ queryKey: ["salary"] });
    },
    onError: (err) => {
      if (toastOnError) toast.error(err instanceof ApiError ? err.message : "Could not save the change.");
    },
  });
}

export const useSaveRevision = () =>
  useSalaryMutation(
    ({ id, input }: { id?: string | undefined; input: SalaryRevisionInput }) =>
      id ? api.updateRevision(id, input) : api.addRevision(input),
    "Salary saved.",
  );
export const useDeleteRevision = () => useSalaryMutation(api.deleteRevision, "Salary entry deleted.", true);

export const useSaveBonus = () =>
  useSalaryMutation(
    ({ id, input }: { id?: string | undefined; input: SalaryBonusInput }) =>
      id ? api.updateBonus(id, input) : api.addBonus(input),
    "Bonus saved.",
  );
export const useDeleteBonus = () => useSalaryMutation(api.deleteBonus, "Bonus deleted.", true);

export const useSetLeaveOverride = () =>
  useSalaryMutation(
    ({ month, input }: { month: string; input: LeaveOverrideInput }) => api.setLeaveOverride(month, input),
    "Leave days saved.",
  );
export const useClearLeaveOverride = () =>
  useSalaryMutation(api.clearLeaveOverride, "Using leave from attendance again.");
