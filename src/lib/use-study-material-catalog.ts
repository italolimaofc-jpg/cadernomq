import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePublicQuestionMeta } from "@/lib/public-bank";
import { useSession } from "@/lib/store";
import { useTaxonomyV2 } from "@/lib/use-taxonomy-v2";
import type { QuestionTopicFacet } from "@/lib/study-question-filters";

export function useStudyMaterialCatalog() {
  const { session, accountVersion } = useSession();
  const owner = session?.user.id;
  const publicMeta = usePublicQuestionMeta();
  const taxonomy = useTaxonomyV2(Boolean(owner));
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

  // When the legacy metadata call is unavailable, the versioned taxonomy can still expose
  // active pairs without hiding links to private materials or inventing question counts.
  const publicTopics = useMemo(() => publicMeta.data ?? taxonomy.data?.facetas.filter(f => f.quantidade > 0).map(f => ({
    kind: "subject", parent: f.area, value: f.assunto, n: f.quantidade,
  })), [publicMeta.data, taxonomy.data]);
  const facets = useMemo(
    () => [...(publicTopics ?? []), ...(ownMeta.data ?? [])],
    [publicTopics, ownMeta.data],
  );
  return {
    facets,
    publicTopics,
    privateTopics: ownMeta.data,
    ...(taxonomy.data ? { taxonomy: taxonomy.data } : {}),
    pending: publicMeta.isPending || (!!owner && ownMeta.isPending),
    partial: publicMeta.isError || ownMeta.isError,
    retry: () => {
      if (publicMeta.isError) void publicMeta.refetch();
      if (ownMeta.isError) void ownMeta.refetch();
    },
  };
}
