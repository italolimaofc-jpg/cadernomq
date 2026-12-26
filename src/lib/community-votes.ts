import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type VoteKind = "summary" | "deck" | "notebook" | "kit";
export type Vote = -1 | 0 | 1;
export type VoteCounts = { material_id: string; likes: number; dislikes: number; my_vote: Vote };

function isVoteCounts(value: unknown): value is VoteCounts {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<VoteCounts>;
  return (
    typeof row.material_id === "string" &&
    Number.isSafeInteger(row.likes) &&
    row.likes! >= 0 &&
    Number.isSafeInteger(row.dislikes) &&
    row.dislikes! >= 0 &&
    (row.my_vote === -1 || row.my_vote === 0 || row.my_vote === 1)
  );
}

export function useCommunityVotes(
  userId: string | null,
  kind: VoteKind,
  ids: readonly string[],
  enabled = true,
) {
  const client = useQueryClient();
  const unique = [...new Set(ids)].sort();
  const key = ["community-votes", userId, kind, unique] as const;
  const query = useQuery({
    queryKey: key,
    enabled: !!userId && enabled && unique.length > 0,
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .rpc("community_material_vote_counts", {
          p_kind: kind,
          p_ids: unique,
        })
        .abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data) || !data.every(isVoteCounts)) throw new Error("Invalid vote counts");
      return Object.fromEntries(data.map((row) => [row.material_id, row]));
    },
  });
  async function setVote(id: string, vote: Vote) {
    if (!userId || !unique.includes(id)) throw new Error("Invalid material");
    await client.cancelQueries({ queryKey: key, exact: true });
    const { data, error } = await supabase.rpc("community_material_vote_set", {
      p_kind: kind,
      p_id: id,
      p_vote: vote,
    });
    if (error) throw error;
    if (!isVoteCounts(data) || data.material_id !== id) throw new Error("Invalid vote response");
    client.setQueriesData<Record<string, VoteCounts>>(
      { queryKey: ["community-votes", userId, kind] },
      (old) => (old && id in old ? { ...old, [id]: data } : old),
    );
    return data;
  }
  return { counts: query.data, setVote, retry: query.refetch, failed: query.isError };
}

export type CommunityVotes = ReturnType<typeof useCommunityVotes>;
