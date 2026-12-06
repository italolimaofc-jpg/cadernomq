import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { performanceEventsForQuestion, type DashboardEvent } from "./dashboard-performance";

const ANSWER_LIMIT = 200;
const TOPIC_LIMIT = 80;
const ERROR = "Não foi possível carregar o desempenho do Banco Público.";

export const dashboardPublicEventsKey = (uid: string | undefined) => ["dashboard-public-events", uid] as const;

/** Read only the learner's metrics and the classifications of the questions they have attempted. */
export async function fetchDashboardPublicEvents(uid: string, signal: AbortSignal): Promise<DashboardEvent[]> {
  const events: DashboardEvent[] = [];
  let cursor: string | undefined;
  while (true) {
    let query = supabase.from("user_answers")
      .select("question_id,correct,answered_at,hist:detail->hist,ms:detail->ms")
      .eq("user_id", uid)
      .eq("bank", "public")
      .order("question_id")
      .limit(ANSWER_LIMIT);
    if (cursor) query = query.gt("question_id", cursor);
    const { data: attempts, error } = await query.abortSignal(signal);
    if (error || !attempts) throw new Error(ERROR);
    if (!attempts.length) return events;

    for (let i = 0; i < attempts.length; i += TOPIC_LIMIT) {
      const batch = attempts.slice(i, i + TOPIC_LIMIT);
      const { data: topics, error } = await supabase.from("public_questions")
        .select("id,area,subject")
        .in("id", batch.map(attempt => attempt.question_id))
        .abortSignal(signal);
      if (error || !topics) throw new Error(ERROR);
      const byId = new Map(topics.map(topic => [topic.id, topic] as const));
      for (const attempt of batch) {
        const question = byId.get(attempt.question_id);
        if (question) {
          for (const event of performanceEventsForQuestion(question, {
            at: Date.parse(attempt.answered_at),
            correct: attempt.correct,
            ms: attempt.ms,
            hist: attempt.hist,
          })) events.push(event);
        }
      }
    }

    if (attempts.length < ANSWER_LIMIT) return events;
    const next = attempts.at(-1)?.question_id;
    if (!next || next === cursor) throw new Error(ERROR);
    cursor = next;
  }
}

export function useDashboardPublicEvents(uid: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: dashboardPublicEventsKey(uid),
    queryFn: ({ signal }) => fetchDashboardPublicEvents(uid!, signal),
    enabled: enabled && !!uid,
    staleTime: 60_000,
  });
}
