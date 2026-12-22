import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { SummaryCommentAnchor } from "./summary-comment-anchor";
export type SummaryComment = Database["public"]["Tables"]["summary_comments"]["Row"];

export function useSummaryComments(owner: string | null, summaryId: string | null) {
  const key = ["summary-comments", owner, summaryId] as const;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: key,
    enabled: !!owner && !!summaryId,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
      const result: SummaryComment[] = [];
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase
          .from("summary_comments")
          .select("*")
          .eq("user_id", owner!)
          .eq("summary_id", summaryId!)
          .order("created_at")
          .order("id")
          .range(offset, offset + 199)
          .abortSignal(signal);
        if (error) throw error;
        result.push(...data);
        if (data.length < 200) return result;
      }
    },
  });
  function ids() {
    if (!owner || !summaryId) throw new Error("Abra um resumo da sua conta.");
    return { owner, summaryId };
  }
  function put(row: SummaryComment) {
    client.setQueryData<SummaryComment[]>(key, (old) =>
      [...(old ?? []).filter((n) => n.id !== row.id), row].sort(
        (a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
      ),
    );
    void client.invalidateQueries({ queryKey: key, exact: true });
  }
  async function create(anchor: SummaryCommentAnchor, body: string, id: string) {
    const scope = ids();
    // A lost response can be retried with the same client-generated ID, without duplicating the comment.
    const result = await supabase
      .from("summary_comments")
      .insert({
        ...anchor,
        body: body.trim(),
        id,
        summary_id: scope.summaryId,
        user_id: scope.owner,
      })
      .select("*")
      .single();
    if (result.error) {
      if (result.error.code !== "23505") throw result.error;
      const existing = await supabase
        .from("summary_comments")
        .select("*")
        .eq("id", id)
        .eq("user_id", scope.owner)
        .eq("summary_id", scope.summaryId)
        .single();
      if (
        existing.error ||
        !existing.data ||
        existing.data.quote !== anchor.quote ||
        existing.data.start_offset !== anchor.start_offset ||
        existing.data.prefix !== anchor.prefix ||
        existing.data.suffix !== anchor.suffix
      )
        throw result.error;
      // If the user edited the draft after a lost response, persist that explicit edit.
      if (existing.data.body !== body.trim()) {
        const revised = await supabase
          .from("summary_comments")
          .update({ body: body.trim() })
          .eq("id", id)
          .eq("user_id", scope.owner)
          .eq("summary_id", scope.summaryId)
          .select("*")
          .single();
        if (revised.error) throw revised.error;
        put(revised.data);
        return revised.data;
      }
      put(existing.data);
      return existing.data;
    }
    put(result.data);
    return result.data;
  }
  async function edit(id: string, body: string) {
    const scope = ids();
    const { data, error } = await supabase
      .from("summary_comments")
      .update({ body: body.trim() })
      .eq("id", id)
      .eq("user_id", scope.owner)
      .eq("summary_id", scope.summaryId)
      .select("*")
      .single();
    if (error) throw error;
    put(data);
  }
  async function remove(id: string) {
    const scope = ids();
    const { error } = await supabase
      .from("summary_comments")
      .delete()
      .eq("id", id)
      .eq("user_id", scope.owner)
      .eq("summary_id", scope.summaryId);
    if (error) throw error;
    client.setQueryData<SummaryComment[]>(key, (old) => (old ?? []).filter((n) => n.id !== id));
    void client.invalidateQueries({ queryKey: key, exact: true });
  }
  return { query, create, edit, remove };
}
