import { supabase } from "@/integrations/supabase/client";
import type { Attempt } from "./store";

// Todo site implantado, inclusive a prévia, usa o servidor. O caminho legado
// fica limitado ao fixture de testes sem RPC; HML explícito exige aprovação.
const productionUrl = "https://c--f47d6958-a163-43c9-a1f7-7b03874da753-prod.lovable.cloud";
const project = import.meta.env["VITE_HML_PROJECT_REF"];
const approved = import.meta.env["VITE_HML_RPC_VALIDADA"];
const url = import.meta.env["VITE_SUPABASE_URL"]?.replace(/\/+$/, "");

export function sharedAttemptEnabled(type: string) {
  if (!["fechada", "certo_errado", "verdadeiro_falso", "discursiva"].includes(type)) return false;
  if (!project && !approved) return url === productionUrl || (import.meta.env.MODE !== "test" && !!url);
  if (!project || !/^[a-z0-9]{20}$/.test(project) || project === "sbfyomcyrfuakvotstxf" ||
      approved !== project || url !== `https://${project}.supabase.co`) {
    throw new Error("A gravação de tentativas ainda não foi liberada neste ambiente.");
  }
  return true;
}

type Event = {
  userId: string;
  bank: "public" | "private";
  questionId: string;
  selected: string;
  at: number;
  ms: number | undefined;
  gapH: number;
  type?: string;
  response?: string | undefined;
};

export async function recordSharedAttempt(event: Event) {
  const id = crypto.randomUUID();
  const args = {
    p_user_id: event.userId, p_event_id: id, p_question_id: event.questionId,
    p_bank: event.bank, p_selected: event.selected, p_answered_at: new Date(event.at).toISOString(),
    p_ms: event.ms ? Math.min(900000, Math.max(0, Math.round(event.ms))) : null,
    p_streak_cutoff: Math.floor(event.at - event.gapH * 3600000),
  };
  // Repetir somente falhas de transporte, com o mesmo recibo em caso de resposta perdida.
  for (let attempt = 0; attempt < 2; attempt++) {
    const extended = event.type === "verdadeiro_falso" || event.type === "discursiva";
    const { data, error, status } = extended
      ? await supabase.rpc("sync_extended_question_attempt", { ...args, p_response: event.response ?? null })
      : await supabase.rpc("sync_question_attempt", args);
    if (!error && data === id) return;
    if (status !== 0 && status < 500) break;
  }
  throw new Error("Não foi possível confirmar a tentativa. Atualize o banco antes de responder novamente.");
}

// Uma falha de leitura após o recibo não invalida a gravação.
export async function readSharedAttempt(userId: string, bank: Event["bank"], questionId: string): Promise<Attempt | null> {
  try {
    if (bank === "private") {
      const { data, error } = await supabase.from("questions").select("attempt")
        .eq("user_id", userId).eq("id", questionId).maybeSingle();
      return error || !data?.attempt ? null : data.attempt as unknown as Attempt;
    }
    const { data, error } = await supabase.from("user_answers").select("selected,correct,answered_at,result,detail,response")
      .eq("user_id", userId).eq("bank", bank).eq("question_id", questionId).maybeSingle();
    if (error || !data) return null;
    return {
      ...(data.detail as Partial<Attempt> | null), selected: data.selected, correct: data.correct,
      at: Date.parse(data.answered_at), ...(data.response ? { response: data.response } : {}), ...(data.result ? { result: data.result as NonNullable<Attempt["result"]> } : {}),
    };
  } catch {
    return null;
  }
}
