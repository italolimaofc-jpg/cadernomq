import { useQuery } from "@tanstack/react-query";
import { fetchTaxonomyV2 } from "./canonical-taxonomy";

export function useTaxonomyV2(enabled = true) {
  return useQuery({
    queryKey: ["canonical-taxonomy", 2],
    queryFn: async ({ signal }) => {
      try {
        return await fetchTaxonomyV2(signal);
      } catch (error) {
        signal.throwIfAborted();
        return null;
      }
    },
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}
