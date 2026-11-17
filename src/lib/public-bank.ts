import { useCallback, useEffect, useRef, useState } from "react";
import { getReviewCfg, nextStreak } from "./review";
import { supabase } from "@/integrations/supabase/client";
import { pushHist, grade, questionType, TIPO_DB, type Attempt, type Question } from "./store";

export type PublicQuestion = Question & { instituicao: string | null; ano: number | null; tipo: string };
export type PublicInput = Omit<PublicQuestion, "id" | "source" | "difficulty" | "tipo">;

type S = { ready: boolean; isAdmin: boolean; questions: PublicQuestion[]; attempts: Record<string, Attempt> };

/** Public bank: everyone signed in reads; only admins write (enforced by RLS). Progress lives in user_answers. */
export function usePublicBank() {
  const [s, setS] = useState<S>({ ready: false, isAdmin: false, questions: [], attempts: {} });
  const attemptsRef = useRef(s.attempts);
  attemptsRef.current = s.attempts;

  const load = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return;
    // Busca em lotes de 1000 (limite por requisição do banco) até trazer tudo.
    const all = async <T,>(mk: (from: number, to: number) => PromiseLike<{ data: T[] | null }>) => {
      const out: T[] = [];
      for (let i = 0; ; i += 1000) {
        const { data } = await mk(i, i + 999);
        out.push(...(data ?? []));
        if (!data || data.length < 1000) return out;
      }
    };
    const [qs, ans, { data: roles }] = await Promise.all([
      all((a, b) => supabase.from("public_questions").select("*").order("created_at").order("id").range(a, b)),
      all((a, b) => supabase.from("user_answers").select("question_id, selected, correct, answered_at, response, result, detail").eq("bank", "public").order("question_id").range(a, b)),
      supabase.from("user_roles").select("role").eq("user_id", u.user.id),
    ]);
    const attempts: Record<string, Attempt> = {};
    (ans ?? []).forEach((a) => (attempts[a.question_id] = { selected: a.selected, correct: a.correct, at: Date.parse(a.answered_at), ...(a.response ? { response: a.response } : {}), ...(a.result ? { result: a.result as NonNullable<Attempt["result"]> } : {}), ...((a.detail as object | null) ?? {}) }));
    setS({
      ready: true,
      isAdmin: !!roles?.some((r) => r.role === "admin"),
      attempts,
      questions: (qs ?? []).map((r) => ({
        id: r.id, source: r.instituicao ?? r.banca ?? "Banco Público", area: r.area, subject: r.subject, statement: r.statement,
        options: r.options as Question["options"], answer: r.answer, explanation: r.explanation, images: r.images ?? [],
        instituicao: r.instituicao ?? r.banca, ano: r.ano, tipo: r.tipo,
      })),
    });
  }, []);
  useEffect(() => void load(), [load]);

  const answer = useCallback(async (q: PublicQuestion, selected: string, response?: string, ms?: number) => {
    const g = grade(q, selected);
    const st = nextStreak(attemptsRef.current[q.id], g.correct, getReviewCfg().gapH);
    const d = { ...(g.total ? { hits: g.hits, total: g.total } : {}), ...st, ...(ms ? { ms } : {}), hist: pushHist(attemptsRef.current[q.id], { at: Date.now(), c: g.correct, s: selected, ...(ms ? { ms } : {}) }) };
    const detail = Object.keys(d).length ? d : null;
    setS((p) => ({ ...p, attempts: { ...p.attempts, [q.id]: { selected, correct: g.correct, result: g.result, at: Date.now(), ...(detail ?? {}), ...(response ? { response } : {}) } } }));
    await supabase.from("user_answers").upsert({ question_id: q.id, bank: "public", selected, correct: g.correct, result: g.result, response: response ?? null, detail, answered_at: new Date().toISOString() }, { onConflict: "user_id,question_id,bank" });
  }, []);
  const reset = useCallback(async (ids?: string[]) => {
    let qy = supabase.from("user_answers").delete().eq("bank", "public");
    if (ids) qy = qy.in("question_id", ids);
    await qy;
    setS((p) => {
      if (!ids) return { ...p, attempts: {} };
      const a = { ...p.attempts };
      ids.forEach((i) => delete a[i]);
      return { ...p, attempts: a };
    });
  }, []);
  const save = useCallback(async (input: PublicInput, id?: string) => {
    const row = { area: input.area || "Geral", subject: input.subject, statement: input.statement, options: input.options, answer: input.answer ?? "", explanation: input.explanation, instituicao: input.instituicao, ano: input.ano, images: input.images, tipo: TIPO_DB[questionType(input)] };
    const { error } = id ? await supabase.from("public_questions").update(row).eq("id", id) : await supabase.from("public_questions").insert(row);
    if (error) throw new Error("Não foi possível salvar (apenas administradores podem alterar o banco público).");
    await load();
  }, [load]);
  const saveMany = useCallback(async (inputs: PublicInput[]) => {
    const rows = inputs.map((input) => ({ area: input.area || "Geral", subject: input.subject, statement: input.statement, options: input.options, answer: input.answer ?? "", explanation: input.explanation, instituicao: input.instituicao, ano: input.ano, images: input.images ?? [], tipo: TIPO_DB[questionType(input)] }));
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await supabase.from("public_questions").insert(rows.slice(i, i + 100));
      if (error) { await load(); throw new Error("Não foi possível importar (apenas administradores podem alterar o banco público)."); }
    }
    await load();
  }, [load]);
  const remove = useCallback(async (id: string) => {
    const { error } = await supabase.from("public_questions").delete().eq("id", id);
    if (error) throw new Error("Não foi possível excluir.");
    await load();
  }, [load]);

  const updateMany = useCallback(async (ids: string[], patch: { area?: string; subject?: string; instituicao?: string | null; ano?: number | null }) => {
    const { error } = await supabase.from("public_questions").update(patch).in("id", ids);
    if (error) throw error;
    await load();
  }, [load]);

  const removeMany = useCallback(async (ids: string[]) => {
    const { error } = await supabase.from("public_questions").delete().in("id", ids);
    if (error) throw error;
    await load();
  }, [load]);

  return { ...s, answer, reset, save, saveMany, remove, updateMany, removeMany };
}
