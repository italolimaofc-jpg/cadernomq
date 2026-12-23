import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getSummaryExcerpts } from "./summary-excerpts.functions";

const columns = "id,user_id,title,area,subject,is_public,created_at,updated_at";
export const SUMMARY_PAGE_SIZE = 25;
const CATALOG_BATCH_SIZE = 500;
const CATALOG_STALE_TIME = 60_000;
const catalogKey = (userId: string | null) => ["summary-catalog", userId] as const;

export type SummaryMetadata = {
  id: string;
  user_id: string;
  title: string;
  area: string;
  subject: string;
  is_public: boolean;
  created_at: string;
  updated_at: string;
};

export function useSummaryCatalog(
  userId: string | null,
  ownOnly = false,
  enabled = true,
  publicOnly = false,
) {
  return useQuery({
    queryKey: [...catalogKey(userId), ownOnly, ...(publicOnly ? ["public"] : [])],
    enabled: !!userId && enabled,
    staleTime: CATALOG_STALE_TIME,
    queryFn: async ({ signal }) => {
      const results: SummaryMetadata[] = [];
      for (let offset = 0; ; offset += CATALOG_BATCH_SIZE) {
        let base = supabase.from("summaries").select(columns);
        if (publicOnly) base = base.eq("is_public", true);
        const { data, error } = await (ownOnly ? base.eq("user_id", userId!) : base)
          .order("title")
          .order("id")
          .range(offset, offset + CATALOG_BATCH_SIZE - 1)
          .abortSignal(signal);
        if (error) throw error;
        results.push(...data);
        if (data.length < CATALOG_BATCH_SIZE) return results;
      }
    },
  });
}

export function useInvalidateSummaryCatalog(userId: string | null) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: catalogKey(userId) });
}

export function useSummaryDetail(
  userId: string | null,
  id: string | null,
  publicOnly = false,
  ownOnly = false,
) {
  const detail = useQuery({
    queryKey: ["summary-detail", userId, id, publicOnly, ownOnly],
    enabled: !!userId && !!id,
    gcTime: 0,
    refetchOnWindowFocus: "always",
    retry: false,
    queryFn: async ({ signal }) => {
      let query = supabase.from("summaries").select(`${columns},content`).eq("id", id!);
      if (publicOnly) query = query.eq("is_public", true);
      if (ownOnly) query = query.eq("user_id", userId!);
      const { data, error } = await query.abortSignal(signal).maybeSingle();
      if (error || !data) throw new Error("Não foi possível abrir o resumo.");
      return data;
    },
  });
  // On revalidation the query library may retain prior data alongside an error.
  return { ...detail, data: detail.isError ? undefined : detail.data };
}

export function useSummaryExcerpts(
  userId: string | null,
  rows: readonly SummaryMetadata[],
  publicOnly: boolean,
  enabled = true,
) {
  const queryClient = useQueryClient();
  const readExcerpts = useServerFn(getSummaryExcerpts);
  const prefix = ["summary-excerpts", userId, publicOnly] as const;
  const excerptKey = (row: { id: string; updated_at: string }) =>
    [...prefix, row.id, row.updated_at] as const;
  return useQuery({
    queryKey: [...prefix, rows.map((row) => [row.id, row.updated_at])],
    enabled: !!userId && enabled && rows.length > 0,
    staleTime: CATALOG_STALE_TIME,
    retry: false,
    queryFn: async ({ signal }) => {
      const excerpts: Record<string, string> = {};
      const missing = rows.filter((row) => {
        const cached = queryClient.getQueryState<string>(excerptKey(row));
        if (cached?.data === undefined || Date.now() - cached.dataUpdatedAt >= CATALOG_STALE_TIME)
          return true;
        excerpts[row.id] = cached.data;
        return false;
      });
      // Cold searches read excerpts over all filtered results, in bounded requests.
      for (let offset = 0; offset < missing.length; offset += SUMMARY_PAGE_SIZE) {
        signal.throwIfAborted();
        const ids = missing.slice(offset, offset + SUMMARY_PAGE_SIZE).map((row) => row.id);
        const batch = await readExcerpts({ data: { ids, publicOnly }, signal });
        for (const row of batch) {
          queryClient.setQueryData(excerptKey(row), row.excerpt);
          excerpts[row.id] = row.excerpt;
        }
      }
      return excerpts;
    },
  });
}

export function matchesCommunitySummary(row: SummaryMetadata, excerpt: string, term: string) {
  return `${row.title} ${excerpt}`.toLowerCase().includes(term);
}
