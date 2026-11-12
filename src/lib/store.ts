import { splitNew } from "@/lib/duplicates";
import { useEffect, useState, useCallback } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { NewQuestion as ExtractedQuestion } from "./extract.functions";
import { resolveImage } from "./images";
import { getReviewCfg, nextStreak } from "./review";

export type Question = Omit<ExtractedQuestion, "images"> & { id: string; source: string; images: string[]; difficulty?: string | null };
export const DIFFICULTIES = ["Fácil", "Média", "Difícil"] as const;
/** ms = total time spent on the question across attempts (each attempt capped at 15 min). */
/** selected: letter (fechada/C-E), V/F sequence, or self-assessment (discursiva). response: typed answer for discursivas. */
export type Attempt = { selected: string; correct: boolean; at: number; ms?: number; response?: string; result?: "acertou" | "parcial" | "errou"; hits?: number; total?: number; streak?: number; streakAt?: number; hist?: Hist[] };
/** One entry per answer: at, c=correct, s=selected, ms=time on that try. */
export type Hist = { at: number; c: boolean; s: string; ms?: number };
export const pushHist = (prev: Attempt | undefined, h: Hist): Hist[] => [...(prev?.hist ?? (prev ? [{ at: prev.at, c: prev.correct, s: prev.selected }] : [])), h].slice(-50);
export const MAX_MS = 15 * 60_000;
type State = {
  ready: boolean;
  session: Session | null;
  displayName: string | null;
  questions: Question[];
  attempts: Record<string, Attempt>;
  notes: Record<string, string>;
  tags: Record<string, string[]>;
  highlights: Record<string, string[]>;
};

const blank = { questions: [], attempts: {}, notes: {}, tags: {}, highlights: {} };
let state: State = { ready: false, session: null, displayName: null, ...blank };
const listeners = new Set<() => void>();
let started = false;

function set(p: Partial<State>) {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

type Row = {
  id: string; source: string; area: string; subject: string; statement: string;
  options: unknown; answer: string | null; explanation: string | null;
  attempt: unknown; note: string | null; tags: string[]; images: string[] | null;
  difficulty: string | null; highlights: string[] | null;
};

async function load(session: Session | null) {
  if (!session) return set({ ready: true, session: null, displayName: null, ...blank });
  set({ session });
  const [{ data: rows }, { data: prof }] = await Promise.all([
    supabase.from("questions").select("*").order("created_at"),
    supabase.from("profiles").select("display_name").eq("id", session.user.id).maybeSingle(),
  ]);
  const qs: Question[] = [], attempts: State["attempts"] = {}, notes: State["notes"] = {}, tags: State["tags"] = {}, highlights: State["highlights"] = {};
  for (const r of (rows ?? []) as Row[]) {
    qs.push({ id: r.id, source: r.source, area: r.area, subject: r.subject, statement: r.statement, options: r.options as Question["options"], answer: r.answer, explanation: r.explanation, images: r.images ?? [], difficulty: r.difficulty });
    if (r.highlights?.length) highlights[r.id] = r.highlights;
    if (r.attempt) attempts[r.id] = r.attempt as Attempt;
    if (r.note) notes[r.id] = r.note;
    if (r.tags?.length) tags[r.id] = r.tags;
  }
  set({ ready: true, displayName: prof?.display_name ?? null, questions: qs, attempts, notes, tags, highlights });
}

function start() {
  if (started) return;
  started = true;
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "TOKEN_REFRESHED") return set({ session });
    if (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") void load(session);
  });
  // Long-lived login: refresh the token whenever the app/tab comes back, and hourly.
  if (typeof window !== "undefined") {
    const keep = () => { if (document.visibilityState === "visible") void supabase.auth.getSession(); };
    document.addEventListener("visibilitychange", keep);
    window.addEventListener("focus", keep);
    window.addEventListener("online", keep);
    setInterval(keep, 50 * 60_000);
  }
}

async function patch(id: string, values: Record<string, unknown>) {
  const { error } = await supabase.from("questions").update(values as never).eq("id", id);
  if (error) console.error(error);
}

export type QType = "Discursivas" | "Fechadas" | "Certo ou Errado" | "V/F";
export const QTYPES: QType[] = ["Fechadas", "Certo ou Errado", "V/F", "Discursivas"];
/** V/F por afirmações: options are numbered statements and answer is a V/F sequence (e.g. "VFVVF"). */
export function isVFMulti(q: Pick<Question, "options" | "answer">) {
  const a = (q.answer ?? "").trim().toUpperCase();
  return q.options.length >= 2 && /^[VF]+$/.test(a) && a.length === q.options.length && q.options.every((o) => /^\d+$/.test(o.letter));
}
/** Binary questions (legacy V/F or C/E letters) are "Certo ou Errado". */
export function questionType(q: Pick<Question, "options"> & { answer?: string | null }): QType {
  if (q.options.length < 2) return "Discursivas";
  if (isVFMulti({ options: q.options, answer: q.answer ?? null })) return "V/F";
  const l = q.options.map((o) => o.letter.toUpperCase()).sort().join("");
  return l === "FV" || l === "CE" ? "Certo ou Errado" : "Fechadas";
}
export const TIPO_DB: Record<QType, string> = { Fechadas: "fechada", "Certo ou Errado": "certo_errado", "V/F": "verdadeiro_falso", Discursivas: "discursiva" };
export type Result = "acertou" | "parcial" | "errou";
export const RESULT_LABEL: Record<Result, string> = { acertou: "Acertei", parcial: "Parcial", errou: "Errei" };

/** Grades an answer. V/F: selected is the user's sequence; correct only if every item matches. Discursiva: selected is the self-assessment. */
export function grade(q: Question, selected: string): { correct: boolean; result: Result; hits?: number; total?: number } {
  const t = questionType(q);
  if (t === "Discursivas") {
    const r = (["acertou", "parcial", "errou"].includes(selected) ? selected : "errou") as Result;
    return { correct: r === "acertou", result: r };
  }
  const s = selected.trim().toUpperCase();
  if (t === "V/F") {
    const a = (q.answer ?? "").toUpperCase();
    const hits = [...a].filter((c, i) => s[i] === c).length;
    const correct = hits === a.length;
    return { correct, result: correct ? "acertou" : "errou", hits, total: a.length };
  }
  const correct = !!q.answer && q.answer.trim().toUpperCase() === s;
  return { correct, result: correct ? "acertou" : "errou" };
}
export function isCorrect(q: Question, selected: string) {
  return grade(q, selected).correct;
}

export function useStore() {
  const [s, setS] = useState<State>(state);
  useEffect(() => {
    const sync = () => setS(state);
    listeners.add(sync);
    start();
    sync();
    return () => void listeners.delete(sync);
  }, []);

  const addQuestions = useCallback(async (all: ExtractedQuestion[], source: string) => {
    const { fresh: qs, repeated } = splitNew(all, state.questions);
    if (!qs.length) return { added: 0, skipped: repeated.length };
    const imgs = await Promise.all(qs.map((q) => Promise.all((q.images ?? []).map(resolveImage))));
    const { data, error } = await supabase
      .from("questions")
      .insert(qs.map((q, i) => ({ source, area: q.area, subject: q.subject, statement: q.statement, options: q.options, answer: q.answer, explanation: q.explanation, images: imgs[i]!, tags: q.tags ?? [] })))
      .select("id, source, area, subject, statement, options, answer, explanation, images, difficulty");
    if (error) throw new Error("Não foi possível salvar as questões.");
    const added = (data ?? []) as Question[];
    const t = { ...state.tags };
    added.forEach((q, i) => { if (qs[i]?.tags?.length) t[q.id] = qs[i]!.tags!; });
    set({ questions: [...state.questions, ...added], tags: t });
    return { added: added.length, skipped: repeated.length };
  }, []);
  const answer = useCallback((q: Question, selected: string, ms?: number, response?: string) => {
    const g = grade(q, selected);
    const prevMs = state.attempts[q.id]?.ms;
    const st = nextStreak(state.attempts[q.id], g.correct, getReviewCfg().gapH);
    const a: Attempt = { selected, correct: g.correct, result: g.result, at: Date.now(), ...st, ...(g.total ? { hits: g.hits, total: g.total } : {}), ...(response ? { response } : {}), ...(ms || prevMs ? { ms: (prevMs ?? 0) + (ms ?? 0) } : {}), hist: pushHist(state.attempts[q.id], { at: Date.now(), c: g.correct, s: selected, ...(ms ? { ms } : {}) }) };
    set({ attempts: { ...state.attempts, [q.id]: a } });
    void patch(q.id, { attempt: a });
    void supabase.from("user_answers").upsert({ question_id: q.id, bank: "private", selected, correct: a.correct, result: g.result, response: response ?? null, detail: g.total ? { hits: g.hits, total: g.total } : null, answered_at: new Date().toISOString() }, { onConflict: "user_id,question_id,bank" });
  }, []);
  const reset = useCallback((ids: string[]) => {
    const attempts = { ...state.attempts };
    ids.forEach((i) => { delete attempts[i]; void patch(i, { attempt: null }); });
    if (ids.length) void supabase.from("user_answers").delete().eq("bank", "private").in("question_id", ids);
    set({ attempts });
  }, []);
  const setNote = useCallback((id: string, text: string) => {
    set({ notes: { ...state.notes, [id]: text } });
    void patch(id, { note: text });
  }, []);
  const setTags = useCallback((id: string, list: string[]) => {
    set({ tags: { ...state.tags, [id]: list } });
    void patch(id, { tags: list });
  }, []);
  const setHighlights = useCallback((id: string, list: string[]) => {
    set({ highlights: { ...state.highlights, [id]: list } });
    void patch(id, { highlights: list });
  }, []);
  /** Edit fields of several questions at once. */
  const updateQuestions = useCallback(async (ids: string[], values: Partial<Omit<Question, "id">>) => {
    const { error } = await supabase.from("questions").update(values as never).in("id", ids);
    if (error) throw new Error("Não foi possível salvar as alterações.");
    set({ questions: state.questions.map((q) => (ids.includes(q.id) ? { ...q, ...values } : q)) });
  }, []);
  const deleteQuestions = useCallback(async (ids: string[]) => {
    const { error } = await supabase.from("questions").delete().in("id", ids);
    if (error) throw new Error("Não foi possível excluir.");
    set({ questions: state.questions.filter((q) => !ids.includes(q.id)) });
  }, []);
  const clearAll = useCallback(async () => {
    if (!state.session) return;
    await supabase.from("questions").delete().eq("user_id", state.session.user.id);
    set({ ...blank });
  }, []);

  return { ...s, setHighlights, setNote, setTags, addQuestions, updateQuestions, deleteQuestions, answer, reset, clearAll };
}
