import { useEffect, useState, useCallback } from "react";
import type { ExtractedQuestion } from "./extract.functions";

export type Question = ExtractedQuestion & { id: string; source: string };
export type Attempt = { selected: string; correct: boolean; at: number };
type State = { questions: Question[]; attempts: Record<string, Attempt>; notes?: Record<string, string>; tags?: Record<string, string[]> };

const KEY = "questoes-app-v1";
const empty: State = { questions: [], attempts: {} };
const listeners = new Set<() => void>();
let cache: State | null = null;

function read(): State {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) || "") as State;
  } catch {
    cache = { ...empty };
  }
  return cache!;
}
function write(s: State) {
  cache = s;
  localStorage.setItem(KEY, JSON.stringify(s));
  listeners.forEach((l) => l());
}

export function isCorrect(q: Question, letter: string) {
  return !!q.answer && q.answer.trim().toUpperCase() === letter.trim().toUpperCase();
}

export function useStore() {
  const [state, setState] = useState<State>(empty);
  useEffect(() => {
    const sync = () => setState(read());
    sync();
    listeners.add(sync);
    return () => void listeners.delete(sync);
  }, []);

  const addQuestions = useCallback((qs: ExtractedQuestion[], source: string) => {
    const s = read();
    const added = qs.map((q) => ({ ...q, source, id: crypto.randomUUID() }));
    write({ ...s, questions: [...s.questions, ...added] });
  }, []);
  const answer = useCallback((q: Question, selected: string) => {
    const s = read();
    write({ ...s, attempts: { ...s.attempts, [q.id]: { selected, correct: isCorrect(q, selected), at: Date.now() } } });
  }, []);
  const reset = useCallback((ids: string[]) => {
    const s = read();
    const attempts = { ...s.attempts };
    ids.forEach((i) => delete attempts[i]);
    write({ ...s, attempts });
  }, []);
  const setNote = useCallback((id: string, text: string) => {
    const s = read();
    write({ ...s, notes: { ...(s.notes ?? {}), [id]: text } });
  }, []);
  const setTags = useCallback((id: string, list: string[]) => {
    const s = read();
    write({ ...s, tags: { ...(s.tags ?? {}), [id]: list } });
  }, []);
  const clearAll = useCallback(() => write({ ...empty }), []);

  return { ...state, notes: state.notes ?? {}, setNote, tags: state.tags ?? {}, setTags, addQuestions, answer, reset, clearAll };
}
