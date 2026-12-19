import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePublicQuestionMeta } from "@/lib/public-bank";
import { useSession } from "@/lib/store";
import type { QuestionTopicFacet } from "@/lib/study-question-filters";

export function useStudyMaterialCatalog() {
  const owner = useSession().session?.user.id;
  const publicMeta = usePublicQuestionMeta();
  const ownMeta = useQuery({
    queryKey: ["material-link-own-topics", owner],
    enabled: !!owner,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const records = new Map<string, QuestionTopicFacet>();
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
          records.set(JSON.stringify([area, subject]), {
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
    pending: publicMeta.isPending || (!!owner && ownMeta.isPending),
    partial: publicMeta.isError || ownMeta.isError,
    retry: () => {
      if (publicMeta.isError) void publicMeta.refetch();
      if (ownMeta.isError) void ownMeta.refetch();
    },
  };
}
