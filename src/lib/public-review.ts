import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ReviewTopic } from "./review-ranking";

export type PublicReviewTopic = ReviewTopic & { cooldownStart?: number };

export function reviewTopicIsReady(topic: PublicReviewTopic, gapH: number, now = Date.now()) {
  return topic.cooldownStart === undefined || topic.cooldownStart + gapH * 3_600_000 <= now;
}

const ANSWER_BATCH = 200;
const TOPIC_BATCH = 80;

export const publicReviewKey = (userId: string | undefined) => ["public-review-topics", userId] as const;

/** Match the review RPC, but load only answer IDs/streaks and question classifications. */
export async function fetchPublicReviewTopics(userId: string, goal: number, signal: AbortSignal) {
  const topics: PublicReviewTopic[] = [];
  let cursor: string | undefined;
  while (true) {
    let answers = supabase.from("user_answers")
      .select("question_id,correct,streak:detail->streak,streak_at:detail->streakAt")
      .eq("user_id", userId).eq("bank", "public")
      .order("question_id").limit(ANSWER_BATCH);
    if (cursor) answers = answers.gt("question_id", cursor);
    const { data, error } = await answers.abortSignal(signal);
    if (error || !data) throw new Error("Não foi possível carregar o ranking de revisão.");
    const eligible = data.filter(({ correct, streak }) =>
      streak == null ? !correct : Number(streak) < goal,
    );
    const pending = eligible.map(({ question_id }) => question_id);
    const cooldowns = new Map<string, number>();
    for (const { question_id, streak, streak_at } of eligible) {
      if (Number(streak) > 0 && typeof streak_at === "number" && Number.isFinite(streak_at)) {
        cooldowns.set(question_id, streak_at);
      }
    }
    for (let i = 0; i < pending.length; i += TOPIC_BATCH) {
      const result = await supabase.from("public_questions").select("id,area,subject")
        .in("id", pending.slice(i, i + TOPIC_BATCH)).abortSignal(signal);
      if (result.error || !result.data) throw new Error("Não foi possível carregar o ranking de revisão.");
      for (const topic of result.data) {
        const cooldownStart = cooldowns.get(topic.id);
        topics.push(cooldownStart === undefined ? topic : { ...topic, cooldownStart });
      }
    }
    if (data.length < ANSWER_BATCH) return topics;
    const next = data.at(-1)?.question_id;
    if (!next || next === cursor) throw new Error("Não foi possível carregar o ranking de revisão.");
    cursor = next;
  }
}

export function usePublicReviewTopics(userId: string | undefined, goal: number, enabled: boolean) {
  return useQuery({
    queryKey: [...publicReviewKey(userId), goal],
    enabled: enabled && !!userId,
    staleTime: 60_000,
    queryFn: ({ signal }) => fetchPublicReviewTopics(userId!, goal, signal),
  });
}
