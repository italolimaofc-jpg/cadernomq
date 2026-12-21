import { supabase } from "@/integrations/supabase/client";
import { getReviewCfg } from "@/lib/review";

export type DailyQuestion = {
  id: string;
  area: string;
  subject: string;
  statement: string;
  options: string[];
};

export type DailyResponse = {
  selected: string;
  correct: string;
  is_correct: boolean;
  explanation: string | null;
};

export type DailyChallenge = {
  day: string;
  expires_at: string;
  question: DailyQuestion | null;
  response: DailyResponse | null;
};

export class DailyQuestionError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

function record<K extends string>(value: unknown): Record<K, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<K, unknown>
    : null;
}

export function parseDailyChallenge(raw: unknown): DailyChallenge {
  const d = record<keyof DailyChallenge>(raw);
  if (!d || typeof d.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.day) ||
      typeof d.expires_at !== "string" || !Number.isFinite(Date.parse(d.expires_at))) {
    throw new DailyQuestionError("invalid_payload", "Não foi possível carregar a questão do dia.");
  }
  const q = record<keyof DailyQuestion>(d.question);
  if (d.question !== null && (!q || typeof q.id !== "string" ||
    typeof q.area !== "string" || typeof q.subject !== "string" ||
    typeof q.statement !== "string" || !Array.isArray(q.options) || q.options.length < 2 ||
    q.options.length > 7 || q.options.some((option) => typeof option !== "string"))) {
    throw new DailyQuestionError("invalid_payload", "Não foi possível carregar a questão do dia.");
  }
  const response = record<keyof DailyResponse>(d.response);
  if (d.response !== null && (!q || !response || !isValidDailyLetter(response.selected, (q.options as unknown[]).length) ||
      !isValidDailyLetter(response.correct, (q.options as unknown[]).length) ||
      response.is_correct !== (response.selected === response.correct) ||
      (response.explanation !== null && typeof response.explanation !== "string"))) {
    throw new DailyQuestionError("invalid_payload", "Não foi possível carregar a correção.");
  }
  return {
    day: d.day,
    expires_at: d.expires_at,
    question: q ? { id: q.id as string, area: q.area as string, subject: q.subject as string,
      statement: q.statement as string, options: q.options as string[] } : null,
    response: response ? { selected: response.selected as string, correct: response.correct as string,
      is_correct: response.is_correct as boolean, explanation: response.explanation as string | null } : null,
  };
}

export function isValidDailyLetter(letter: unknown, count: number): letter is string {
  return typeof letter === "string" && /^[A-G]$/.test(letter) && letter.charCodeAt(0) - 65 < count;
}

async function authTokenFor(owner: string): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session?.user.id !== owner) {
    throw new DailyQuestionError("account_changed", "Entre na conta para continuar.");
  }
  return data.session.access_token;
}

export async function readDailyQuestion(owner: string, signal: AbortSignal): Promise<DailyChallenge | null> {
  const token = await authTokenFor(owner);
  const { data, error } = await supabase.rpc("get_daily_question")
    .setHeader("Authorization", `Bearer ${token}`).abortSignal(signal);
  await authTokenFor(owner);
  // Compatibilidade durante o deploy: as telas continuam funcionando antes da migração.
  if (error?.code === "PGRST202") return null;
  if (error) throw new DailyQuestionError(error.code, "Não foi possível carregar a questão do dia.");
  return parseDailyChallenge(data);
}

export async function submitDailyQuestion(owner: string, challenge: DailyChallenge, selected: string): Promise<DailyChallenge> {
  if (!challenge.question || challenge.response || !isValidDailyLetter(selected, challenge.question.options.length)) {
    throw new DailyQuestionError("invalid_selection", "Selecione uma alternativa.");
  }
  const token = await authTokenFor(owner);
  const gap = getReviewCfg().gapH;
  const { data, error } = await supabase.rpc("submit_daily_question", {
    p_day: challenge.day, p_question_id: challenge.question.id, p_answer: selected,
    ...(Number.isFinite(gap) && gap >= 0 ? { p_streak_cutoff: Math.floor(Date.now() - gap * 3_600_000) } : {}),
  }).setHeader("Authorization", `Bearer ${token}`);
  await authTokenFor(owner);
  if (error) throw new DailyQuestionError(error.code, error.code === "22023"
    ? "A questão do dia mudou ou não está disponível. Atualizamos o card."
    : "Não foi possível confirmar a resposta. Tente novamente.");
  const saved = parseDailyChallenge(data);
  if (saved.day !== challenge.day || saved.question?.id !== challenge.question.id || !saved.response) {
    throw new DailyQuestionError("invalid_payload", "Não foi possível confirmar a resposta. Tente novamente.");
  }
  return saved;
}
