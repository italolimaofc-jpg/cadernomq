import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePublicQuestionMeta } from "@/lib/public-bank";
import { useSession } from "@/lib/store";
import type { QuestionTopicFacet } from "@/lib/study-question-filters";

export function useStudyMaterialCatalog() {
  const { session, accountVersion } = useSession();
  const owner = session?.user.id;
  const publicMeta = usePublicQuestionMeta();
  const ownMeta = useQuery({
    queryKey: ["material-link-own-topics", owner, accountVersion],
    enabled: !!owner,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const records = new Map<string, QuestionTopicFacet & { n: number }>();
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase
          .from("questions")
          .select("area,subject")
          .eq("user_id", owner!)
          .order("id")
          .range(offset, offset + 499)
          .abortSignal(signal);
        if (error) throw error;
        for (const { area, subject } of data) {
          const key = JSON.stringify([area, subject]);
          records.set(key, {
            n: (records.get(key)?.n ?? 0) + 1,
            kind: "subject",
            parent: area,
            value: subject,
          });
        }
        if (data.length < 500) return [...records.values()];
      }
    },
  });

  const facets = useMemo(
    () => [...(publicMeta.data ?? []), ...(ownMeta.data ?? [])],
    [publicMeta.data, ownMeta.data],
  );
  return {
    facets,
    publicTopics: publicMeta.data,
    privateTopics: ownMeta.data,
    pending: publicMeta.isPending || (!!owner && ownMeta.isPending),
    partial: publicMeta.isError || ownMeta.isError,
    retry: () => {
      if (publicMeta.isError) void publicMeta.refetch();
      if (ownMeta.isError) void ownMeta.refetch();
    },
  };
}
