import { readSharedAttempt, recordSharedAttempt, sharedAttemptEnabled } from "./shared-attempt";
import { fingerprint as duplicateFingerprint, splitNew } from "@/lib/duplicates";
import { useEffect, useCallback, useSyncExternalStore } from "react";
import type { Session } from "@supabase/supabase-js";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { NewQuestion as ExtractedQuestion } from "./extract.functions";
import { readOfflineFlashcardOwner, setOfflineFlashcardOwner } from "./flashcards-offline";
import { resolveImage } from "./images";
import {
  enqueuePrivateHighlights,
  flushPrivateHighlights,
  pendingPrivateHighlights,
} from "./private-highlight-queue";
import { getReviewCfg, nextStreak } from "./review";

import type { QuestionImagePresentation } from "./question-image-presentation";

import { replacementFields, type StoredVersion, type Version } from "@/lib/duplicate-review";

export type Question = Omit<ExtractedQuestion, "images"> & {
  id: string;
  source: string;
  images: string[];
  banca?: string | null;
  ano?: number | null;
  imagePresentation?: QuestionImagePresentation | undefined;
  difficulty?: string | null;
};
export const DIFFICULTIES = ["Fácil", "Média", "Difícil"] as const;
/** ms = total time spent on the question across attempts (each attempt capped at 15 min). */
/** selected: letter (fechada/C-E), V/F sequence, or self-assessment (discursiva). response: typed answer for discursivas. */
export type Attempt = {
  selected: string;
  correct: boolean;
  at: number;
  ms?: number;
  response?: string;
  result?: "acertou" | "parcial" | "errou";
  hits?: number;
  total?: number;
  streak?: number;
  streakAt?: number;
  hist?: Hist[];
};
/** One entry per answer: at, c=correct, s=selected, ms=time on that try. */
export type Hist = { at: number; c: boolean; s: string; ms?: number };
export const pushHist = (prev: Attempt | undefined, h: Hist): Hist[] =>
  [...(prev?.hist ?? (prev ? [{ at: prev.at, c: prev.correct, s: prev.selected }] : [])), h].slice(
    -50,
  );
export const MAX_MS = 15 * 60_000;
type State = {
  bankStatus: "loading" | "error" | "ready";
  questions: Question[];
  attempts: Record<string, Attempt>;
  notes: Record<string, string>;
  tags: Record<string, string[]>;
  highlights: Record<string, string[]>;
};

const blank = { questions: [], attempts: {}, notes: {}, tags: {}, highlights: {} };
const initialBank: State = { bankStatus: "loading", ...blank };
const initialAuth = {
  recovering: false,
  ready: false,
  session: null as Session | null,
  accountVersion: 0,
};
let state = initialBank;
let auth = initialAuth;
let pendingBank: AbortController | undefined;
const listeners = new Set<() => void>();
let started = false;

function publish() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function set(p: Partial<State>) {
  state = { ...state, ...p };
  publish();
}

type Row = {
  id: string;
  source: string;
  area: string;
  subject: string;
  statement: string;
  options: unknown;
  answer: string | null;
  explanation: string | null;
  attempt: unknown;
  note: string | null;
  tags: string[];
  images: string[] | null;
  difficulty: string | null;
  highlights: string[] | null;
  banca?: string | null;
  ano?: number | null;
};

function mapPrivateQuestion(r: Row): Question {
  const {
    id,
    source,
    area,
    subject,
    statement,
    options,
    answer,
    explanation,
    images,
    difficulty,
    banca,
    ano,
  } = r;
  return {
    id,
    source,
    area,
    subject,
    statement,
    options: options as Question["options"],
    answer,
    explanation,
    images: images ?? [],
    difficulty,
    banca: banca ?? null,
    ano: ano ?? null,
  };
}

export async function fetchPrivateQuestionPage(userId: string, ids: string[], signal: AbortSignal) {
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from("questions")
    .select(
      "id,source,area,subject,statement,options,answer,explanation,images,difficulty,banca,ano,attempt,highlights",
    )
    .eq("user_id", userId)
    .in("id", ids)
    .abortSignal(signal);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    question: mapPrivateQuestion(row as Row),
    attempt: row.attempt ? (row.attempt as unknown as Attempt) : undefined,
    highlights: row.highlights ?? [],
  }));
}

/** Refresh only the new private copy; never replace attempts in the existing in-memory bank. */
export async function incorporateGroupQuestion(owner: string, id: string) {
  if (auth.session?.user.id !== owner || state.bankStatus !== "ready") return;
  try {
    const { data, error } = await supabase
      .from("questions")
      .select("*")
      .eq("user_id", owner)
      .eq("id", id)
      .maybeSingle();
    if (error || !data || auth.session?.user.id !== owner || state.bankStatus !== "ready") return;
    if (!state.questions.some((q) => q.id === id))
      set({ questions: [...state.questions, mapPrivateQuestion(data as Row)] });
  } catch {
    /* The next bank load will read the committed copy. */
  }
}

export async function retryPrivateBank() {
  const userId = auth.session?.user.id;
  if (!userId || pendingBank || state.bankStatus === "ready") return;

  const request = new AbortController();
  pendingBank = request;
  set({ bankStatus: "loading" });
  try {
    const { data, error } = await supabase
      .from("questions")
      .select("*")
      .eq("user_id", userId)
      .order("created_at")
      .abortSignal(request.signal);
    if (request.signal.aborted) return;
    if (error) throw error;

    const questions: Question[] = [];
    const attempts: State["attempts"] = {},
      notes: State["notes"] = {};
    const tags: State["tags"] = {},
      highlights: State["highlights"] = {};
    for (const r of (data ?? []) as Row[]) {
      questions.push(mapPrivateQuestion(r));
      if (r.highlights?.length) highlights[r.id] = r.highlights;
      if (r.attempt) attempts[r.id] = r.attempt as Attempt;
      if (r.note) notes[r.id] = r.note;
      if (r.tags?.length) tags[r.id] = r.tags;
    }
    // A notebook can save a grifo before Meu Banco finishes loading.
    set({
      bankStatus: "ready",
      questions,
      attempts,
      notes,
      tags,
      highlights: { ...highlights, ...state.highlights },
    });
  } catch {
    if (!request.signal.aborted) set({ bankStatus: "error" });
  } finally {
    if (pendingBank === request) pendingBank = undefined;
  }
}

function start() {
  if (started) return;
  started = true;
  supabase.auth.onAuthStateChange((event, session) => {
    if (session || event === "SIGNED_OUT") {
      setOfflineFlashcardOwner(session?.user.id ?? null);
    } else if (event === "INITIAL_SESSION" && navigator.onLine && readOfflineFlashcardOwner()) {
      // INITIAL_SESSION can be null after a failed token refresh. Verify before hiding the local account.
      setTimeout(() => {
        void supabase.auth
          .getSession()
          .then(({ data, error }) => {
            if (!error && !data.session && !auth.session) setOfflineFlashcardOwner(null);
          })
          .catch(() => {});
      }, 0);
    }
    const changed = auth.session?.user.id !== session?.user.id;
    const accountVersion = auth.accountVersion + Number(changed);
    auth = {
      recovering:
        !!session &&
        (event === "PASSWORD_RECOVERY" ||
          (!changed && auth.recovering && event !== "USER_UPDATED")),
      ready: true,
      session,
      accountVersion,
    };
    if (changed) {
      pendingBank?.abort();
      pendingBank = undefined;
      state = session
        ? { ...initialBank, highlights: pendingPrivateHighlights(session.user.id) }
        : initialBank;
      if (session) void Promise.resolve().then(syncPrivateHighlights);
    }
    publish();
  });
  // Long-lived login: refresh the token whenever the app/tab comes back, and hourly.
  if (typeof window !== "undefined") {
    const keep = () => {
      if (document.visibilityState === "visible") void supabase.auth.getSession();
    };
    document.addEventListener("visibilitychange", keep);
    window.addEventListener("focus", keep);
    window.addEventListener("online", keep);
    window.addEventListener("focus", syncPrivateHighlights);
    window.addEventListener("online", syncPrivateHighlights);
    setInterval(keep, 50 * 60_000);
  }
}

function syncPrivateHighlights() {
  const userId = auth.session?.user.id;
  if (!userId) return;
  const version = auth.accountVersion;
  return flushPrivateHighlights(
    userId,
    () => auth.accountVersion === version,
    async (id, list) => {
      const { error } = await supabase
        .from("questions")
        .update({ highlights: list })
        .eq("id", id)
        .eq("user_id", userId);
      if (error) throw error;
    },
  ).finally(() => {
    if (auth.session?.user.id === userId && auth.accountVersion !== version)
      void syncPrivateHighlights();
  });
}

async function patch(id: string, values: Record<string, unknown>) {
  const { error } = await supabase
    .from("questions")
    .update(values as never)
    .eq("id", id);
  if (error) console.error(error);
}

// Keep rapid answers, resets and deletions in the same order as the local state.
const progressWrites = new Map<string, Promise<void>>();

function writePrivateProgress(userId: string, write: () => Promise<void>) {
  const previous = progressWrites.get(userId) ?? Promise.resolve();
  const result = previous.then(() => (auth.session?.user.id === userId ? write() : undefined));
  const settled = result.catch(() => {});
  progressWrites.set(userId, settled);
  void settled.then(() => {
    if (progressWrites.get(userId) === settled) progressWrites.delete(userId);
  });
  return result;
}

async function removePrivateAnswers(userId: string, ids?: string[]) {
  const query = supabase.from("user_answers").delete().eq("user_id", userId).eq("bank", "private");
  const { error } = await (ids ? query.in("question_id", ids) : query);
  if (error) throw new Error("Não foi possível limpar o espelho das respostas do Meu Banco.");
}

function reportProgressError(error: unknown) {
  toast.error(
    error instanceof Error
      ? error.message
      : "Não foi possível sincronizar o progresso do Meu Banco.",
  );
}

export type QType = "Discursivas" | "Fechadas" | "Certo ou Errado" | "V/F";
export const QTYPES: QType[] = ["Fechadas", "Certo ou Errado", "V/F", "Discursivas"];
/** V/F por afirmações: options are numbered statements and answer is a V/F sequence (e.g. "VFVVF"). */
export function isVFMulti(q: Pick<Question, "options" | "answer">) {
  const a = (q.answer ?? "").trim().toUpperCase();
  return (
    q.options.length >= 2 &&
    /^[VF]+$/.test(a) &&
    a.length === q.options.length &&
    q.options.every((o) => /^\d+$/.test(o.letter))
  );
}
/** Binary questions (legacy V/F or C/E letters) are "Certo ou Errado". */
export function questionType(q: Pick<Question, "options"> & { answer?: string | null }): QType {
  if (q.options.length < 2) return "Discursivas";
  if (isVFMulti({ options: q.options, answer: q.answer ?? null })) return "V/F";
  const l = q.options
    .map((o) => o.letter.toUpperCase())
    .sort()
    .join("");
  return l === "FV" || l === "CE" ? "Certo ou Errado" : "Fechadas";
}
export const TIPO_DB: Record<QType, string> = {
  Fechadas: "fechada",
  "Certo ou Errado": "certo_errado",
  "V/F": "verdadeiro_falso",
  Discursivas: "discursiva",
};
export type Result = "acertou" | "parcial" | "errou";
export const RESULT_LABEL: Record<Result, string> = {
  acertou: "Acertei",
  parcial: "Parcial",
  errou: "Errei",
};

/** Grades an answer. V/F: selected is the user's sequence; correct only if every item matches. Discursiva: selected is the self-assessment. */
export function grade(
  q: Question,
  selected: string,
): { correct: boolean; result: Result; hits?: number; total?: number } {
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

export function useSession() {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => auth,
    () => initialAuth,
  );
  useEffect(start, []);
  return snapshot;
}

export function useStore(loadBank = true) {
  const session = useSession();
  const { accountVersion } = session;
  const s = useSyncExternalStore(
    subscribe,
    () => state,
    () => initialBank,
  );
  useEffect(() => {
    if (loadBank && state.bankStatus === "loading") void retryPrivateBank();
  }, [accountVersion, loadBank]);

  const addQuestions = useCallback(
    async (
      all: (ExtractedQuestion & { instituicao?: string | null; ano?: number | null })[],
      source: string,
    ) => {
      if (auth.accountVersion !== accountVersion)
        throw new Error("A conta mudou durante a importação.");
      if (state.bankStatus !== "ready" || !auth.session)
        throw new Error("O Meu Banco ainda não está disponível.");
      const userId = auth.session.user.id;
      const { fresh: qs, repeated } = splitNew(all, state.questions);
      if (!qs.length) return { added: 0, skipped: repeated.length };
      const imgs = await Promise.all(
        qs.map((q) => Promise.all((q.images ?? []).map(resolveImage))),
      );
      if (auth.accountVersion !== accountVersion)
        throw new Error("A conta mudou durante a importação.");
      const { data, error } = await supabase
        .from("questions")
        .insert(
          qs.map((q, i) => ({
            user_id: userId,
            source,
            area: q.area,
            subject: q.subject,
            statement: q.statement,
            options: q.options,
            answer: q.answer,
            explanation: q.explanation,
            images: imgs[i]!,
            tags: q.tags ?? [],
            ...(q.instituicao ? { banca: q.instituicao } : {}),
            ...(q.ano != null && Number.isInteger(q.ano) && q.ano > 0 && q.ano <= 9999
              ? { ano: q.ano }
              : {}),
          })),
        )
        .select(
          "id, source, area, subject, statement, options, answer, explanation, images, difficulty, banca, ano",
        );
      if (error) throw new Error("Não foi possível salvar as questões.");
      const added = (data ?? []) as Question[];
      if (auth.accountVersion !== accountVersion)
        return { added: added.length, skipped: repeated.length };
      const t = { ...state.tags };
      added.forEach((q, i) => {
        if (qs[i]?.tags?.length) t[q.id] = qs[i]!.tags!;
      });
      set({ questions: [...state.questions, ...added], tags: t });
      return { added: added.length, skipped: repeated.length };
    },
    [accountVersion],
  );
  const replaceImportedQuestion = useCallback(
    async (expected: StoredVersion, incoming: Version) => {
      const userId = auth.session?.user.id;
      if (!userId || auth.accountVersion !== accountVersion)
        throw Error("A conta mudou durante a importação.");
      const { data: current, error: readError } = await supabase
        .from("questions")
        .select("id,statement,options,answer,area,subject,banca,ano,explanation,images,tags")
        .eq("user_id", userId)
        .eq("id", expected.id)
        .maybeSingle();
      if (
        readError ||
        !current ||
        duplicateFingerprint(current) !== duplicateFingerprint(expected) ||
        duplicateFingerprint(current) !== duplicateFingerprint(incoming)
      )
        throw Error("A versão do Meu Banco mudou. Abra o arquivo novamente para comparar.");
      const { instituicao, ...fields } = replacementFields(
        { ...current, images: current.images ?? [] },
        incoming,
      );
      const images = incoming.images?.length
        ? await Promise.all(fields.images.map(resolveImage))
        : fields.images;
      if (auth.accountVersion !== accountVersion)
        throw Error("A conta mudou durante a importação.");
      const patch = { ...fields, images, banca: instituicao };
      const request = supabase
        .from("questions")
        .update(patch)
        .eq("user_id", userId)
        .eq("id", current.id)
        .eq("statement", current.statement)
        .eq("options", JSON.stringify(current.options));
      const guarded =
        current.answer === null ? request.is("answer", null) : request.eq("answer", current.answer);
      const { data, error } = await guarded.select("id").maybeSingle();
      if (error || data?.id !== current.id)
        throw Error("Não foi possível confirmar a substituição no Meu Banco.");
      if (auth.accountVersion !== accountVersion) return;
      set({
        questions: state.questions.map((q) => (q.id === current.id ? { ...q, ...patch } : q)),
        tags: { ...state.tags, [current.id]: patch.tags },
      });
    },
    [accountVersion],
  );
  const answer = useCallback(
    (q: Question, selected: string, ms?: number, response?: string, loadedAttempt?: Attempt) => {
      const userId = auth.session?.user.id;
      const version = auth.accountVersion;
      if (!userId || version !== accountVersion) return;
      const at = Date.now();
      const gapH = getReviewCfg().gapH;
      const g = grade(q, selected);
      const previous = state.attempts[q.id] ?? loadedAttempt;
      const prevMs = previous?.ms;
      const st = nextStreak(previous, g.correct, gapH, at);
      let shared: boolean;
      try {
        shared = sharedAttemptEnabled(TIPO_DB[questionType(q)]);
      } catch (error) {
        reportProgressError(error);
        return;
      }
      const a: Attempt = {
        selected,
        correct: g.correct,
        result: g.result,
        at,
        ...st,
        ...(g.total ? { hits: g.hits, total: g.total } : {}),
        ...(response ? { response } : {}),
        ...(ms || prevMs ? { ms: (prevMs ?? 0) + (ms ?? 0) } : {}),
        hist: pushHist(previous, { at, c: g.correct, s: selected, ...(ms ? { ms } : {}) }),
      };
      set({ attempts: { ...state.attempts, [q.id]: a } });
      void writePrivateProgress(userId, async () => {
        if (auth.accountVersion !== version) return;
        if (shared) {
          try {
            await recordSharedAttempt({
              userId,
              bank: "private",
              questionId: q.id,
              selected,
              at,
              ms,
              gapH,
              type: TIPO_DB[questionType(q)],
              response,
            });
          } catch (error) {
            if (auth.accountVersion === version && state.attempts[q.id] === a) {
              const attempts = { ...state.attempts };
              if (previous) attempts[q.id] = previous;
              else delete attempts[q.id];
              set({ attempts });
            }
            throw error;
          }
          const saved = await readSharedAttempt(userId, "private", q.id);
          if (saved && auth.accountVersion === version && state.attempts[q.id] === a) {
            set({ attempts: { ...state.attempts, [q.id]: saved } });
          }
          return;
        }
        const { data, error } = await supabase
          .from("questions")
          .update({ attempt: a })
          .eq("id", q.id)
          .eq("user_id", userId)
          .select("id")
          .maybeSingle();
        if (error || !data) throw new Error("Não foi possível salvar a resposta no Meu Banco.");
        if (auth.session?.user.id !== userId) return;
        const { error: mirrorError } = await supabase.from("user_answers").upsert(
          {
            user_id: userId,
            question_id: q.id,
            bank: "private",
            selected,
            correct: a.correct,
            result: g.result,
            response: response ?? null,
            detail: g.total ? { hits: g.hits, total: g.total } : null,
            answered_at: new Date(a.at).toISOString(),
          },
          { onConflict: "user_id,question_id,bank" },
        );
        if (mirrorError)
          throw new Error("A resposta foi salva no Meu Banco, mas o espelho não foi atualizado.");
      }).catch(reportProgressError);
    },
    [accountVersion],
  );
  const reset = useCallback((ids: string[]) => {
    const userId = auth.session?.user.id;
    if (!userId || !ids.length) return;
    const attempts = { ...state.attempts };
    ids.forEach((id) => delete attempts[id]);
    set({ attempts });
    return writePrivateProgress(userId, async () => {
      // Bulk selections can contain more IDs than fit in a PostgREST URL.
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const { error } = await supabase
          .from("questions")
          .update({ attempt: null })
          .eq("user_id", userId)
          .in("id", batch);
        if (error) throw new Error("Não foi possível redefinir as respostas do Meu Banco.");
        await removePrivateAnswers(userId, batch);
      }
    });
  }, []);
  const setNote = useCallback((id: string, text: string) => {
    set({ notes: { ...state.notes, [id]: text } });
    void patch(id, { note: text });
  }, []);
  const setTags = useCallback((id: string, list: string[]) => {
    set({ tags: { ...state.tags, [id]: list } });
    void patch(id, { tags: list });
  }, []);
  const setHighlights = useCallback(
    (id: string, list: string[]) => {
      const userId = auth.session?.user.id;
      if (!userId || auth.accountVersion !== accountVersion) return;
      enqueuePrivateHighlights(userId, id, list);
      set({ highlights: { ...state.highlights, [id]: list } });
      void syncPrivateHighlights();
    },
    [accountVersion],
  );
  /** Edit fields of several questions at once. */
  const updateQuestions = useCallback(
    async (ids: string[], values: Partial<Omit<Question, "id">>) => {
      if (auth.accountVersion !== accountVersion)
        throw new Error("A conta mudou durante a edição.");
      const { error } = await supabase
        .from("questions")
        .update(values as never)
        .in("id", ids);
      if (error) throw new Error("Não foi possível salvar as alterações.");
      if (auth.accountVersion !== accountVersion) return;
      set({
        questions: state.questions.map((q) => (ids.includes(q.id) ? { ...q, ...values } : q)),
      });
    },
    [accountVersion],
  );
  const deleteQuestions = useCallback(async (ids: string[]) => {
    const userId = auth.session?.user.id;
    if (!userId || !ids.length) return;
    await writePrivateProgress(userId, async () => {
      const { error } = await supabase
        .from("questions")
        .delete()
        .eq("user_id", userId)
        .in("id", ids);
      if (error) throw new Error("Não foi possível excluir.");
      if (auth.session?.user.id === userId) {
        set({ questions: state.questions.filter((q) => !ids.includes(q.id)) });
      }
      await removePrivateAnswers(userId, ids);
    });
  }, []);
  const deleteReviewedDuplicate = useCallback(
    async (deleted: StoredVersion, kept: StoredVersion) => {
      const userId = auth.session?.user.id;
      if (!userId || auth.accountVersion !== accountVersion || deleted.id === kept.id)
        throw Error("A conta ou a comparação mudou.");
      await writePrivateProgress(userId, async () => {
        const { data: rows, error: readError } = await supabase
          .from("questions")
          .select("id,statement,options,answer")
          .eq("user_id", userId)
          .in("id", [deleted.id, kept.id]);
        const row = rows?.find((item) => item.id === deleted.id);
        if (
          readError ||
          !row ||
          rows?.length !== 2 ||
          rows.some((item) => duplicateFingerprint(item) !== duplicateFingerprint(kept)) ||
          auth.accountVersion !== accountVersion
        )
          throw Error("Uma versão mudou. Verifique as repetidas novamente.");
        const request = supabase
          .from("questions")
          .delete()
          .eq("id", row.id)
          .eq("user_id", userId)
          .eq("statement", row.statement)
          .eq("options", JSON.stringify(row.options));
        const guarded =
          row.answer === null ? request.is("answer", null) : request.eq("answer", row.answer);
        const { data, error } = await guarded.select("id").maybeSingle();
        if (error || data?.id !== row.id)
          throw Error("A exclusão não foi confirmada. Verifique as repetidas novamente.");
        if (auth.accountVersion === accountVersion)
          set({ questions: state.questions.filter((q) => q.id !== row.id) });
        await removePrivateAnswers(userId, [row.id]);
      });
    },
    [accountVersion],
  );
  const clearAll = useCallback(async () => {
    const userId = auth.session?.user.id;
    if (!userId) return;
    await writePrivateProgress(userId, async () => {
      const { error } = await supabase.from("questions").delete().eq("user_id", userId);
      if (error) throw new Error("Não foi possível apagar as questões do Meu Banco.");
      if (auth.session?.user.id === userId) set({ ...blank });
      await removePrivateAnswers(userId);
    });
  }, []);

  return {
    ...s,
    ...session,
    setHighlights,
    setNote,
    setTags,
    addQuestions,
    replaceImportedQuestion,
    updateQuestions,
    deleteQuestions,
    deleteReviewedDuplicate,
    answer,
    reset,
    clearAll,
  };
}
