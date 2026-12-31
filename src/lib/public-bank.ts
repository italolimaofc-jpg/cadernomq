import { modalityOr, type ExamTaxonomy, type Modalidade } from "./exam-taxonomy";
import { readSharedAttempt, recordSharedAttempt, sharedAttemptEnabled } from "./shared-attempt";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { md5 } from "js-md5";
import type { Database } from "@/integrations/supabase/types";
import {
  PAGE_SIZE,
  parsePublicSearch,
  cleanSearch,
  type PublicFilters,
  type BankStats,
} from "./public-query";
import { withLegacyPublicTopicPairs } from "./public-taxonomy";
import {
  isMissingPublicTagSchema,
  parsePublicImportTags,
  PUBLIC_TAGS_UNAVAILABLE,
  publicTagArrayFilter,
} from "./public-tags";
import { getReviewCfg, nextStreak } from "./review";
import { publicReviewKey, type PublicReviewTopic } from "./public-review";
import { dashboardPublicEventsKey } from "./use-dashboard-public-events";
import { parseQuestionImagePresentation } from "./question-image-presentation";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRole } from "./account";
import {
  pushHist,
  grade,
  questionType,
  TIPO_DB,
  useSession,
  type Attempt,
  type Question,
} from "./store";

export type PublicQuestion = Question &
  ExamTaxonomy & {
    instituicao: string | null;
    ano: number | null;
    tipo: string;
    tags: string[];
    attention_required?: boolean;
    explanationDeferred?: true;
  };
export type PublicInput = Omit<
  PublicQuestion,
  "id" | "source" | "difficulty" | "tipo" | "tags" | "explanationDeferred" | "attention_required"
> & { tags?: string[] };

/** Only inserts new questions. RLS continues to enforce the administrator role. */
export async function insertPublicQuestions(inputs: PublicInput[]) {
  // Validate the entire file before sending the first batch.
  const rows = inputs.map((input, index) => ({
    area: input.area || "Geral",
    subject: input.subject,
    statement: input.statement,
    options: input.options,
    answer: input.answer ?? "",
    explanation: input.explanation,
    instituicao: input.instituicao,
    ...(input.modalidade === undefined ? {} : { modalidade: input.modalidade }),
    ...(input.especialidade_prova === undefined
      ? {}
      : { especialidade_prova: input.especialidade_prova }),
    ...(input.subtipo_prova === undefined ? {} : { subtipo_prova: input.subtipo_prova }),
    ...(input.instituicao_original === undefined
      ? {}
      : { instituicao_original: input.instituicao_original }),
    ano: input.ano,
    images: input.images ?? [],
    tipo: TIPO_DB[questionType(input)],
    tags: parsePublicImportTags(input.tags, index + 1),
  }));
  for (let i = 0; i < rows.length; i += 100) {
    const batch = rows.slice(i, i + 100);
    // A fully untagged batch can still use the previous schema. Mixed batches
    // supply empty arrays explicitly, avoiding NULL for omitted row fields.
    const payload = batch.some((row) => row.tags.length)
      ? batch
      : batch.map(({ tags: _tags, ...row }) => row);
    const { error } = await supabase.from("public_questions").insert(payload);
    if (error && isMissingPublicTagSchema(error)) throw new Error(PUBLIC_TAGS_UNAVAILABLE);
    if (error?.code === "23514" && error.message.includes("tag")) throw new Error(error.message);
    if (error)
      throw new Error(
        "Não foi possível importar (apenas administradores podem alterar o banco público).",
      );
  }
}

type Meta = { kind: string; value: string; parent: string; n: number };
type DbRow = Omit<
  Database["public"]["Tables"]["public_questions"]["Row"],
  "tags" | "tag_keys" | "image_presentation" | "explanation" | "attention_required"
> & {
  tags?: string[];
  image_presentation?: unknown;
  explanation?: string | null;
  attention_required?: boolean;
};
type AnswerRow = Database["public"]["Tables"]["user_answers"]["Row"];
export function mapPublicQuestion(r: DbRow): PublicQuestion {
  return {
    id: r.id,
    source: r.instituicao ?? r.banca ?? "Banco Público",
    area: r.area,
    subject: r.subject,
    statement: r.statement,
    options: r.options as Question["options"],
    answer: r.answer,
    explanation: r.explanation ?? null,
    images: r.images ?? [],
    imagePresentation: parseQuestionImagePresentation(r.image_presentation, r.images?.length ?? 0),
    instituicao: r.instituicao ?? r.banca,
    ano: r.ano,
    tipo: r.tipo,
    tags: r.tags ?? [],
    attention_required: r.attention_required ?? false,
    modalidade: (r.modalidade as Modalidade | null | undefined) ?? null,
    especialidade_prova: r.especialidade_prova ?? null,
    subtipo_prova: (r.subtipo_prova as ExamTaxonomy["subtipo_prova"]) ?? null,
    instituicao_original: r.instituicao_original ?? null,
  };
}
function mapAttempt(a: AnswerRow): Attempt {
  return {
    selected: a.selected,
    correct: a.correct,
    at: Date.parse(a.answered_at),
    ...(a.response ? { response: a.response } : {}),
    ...(a.result ? { result: a.result as NonNullable<Attempt["result"]> } : {}),
    ...((a.detail as object | null) ?? {}),
  };
}
export type PublicPage = {
  questions: PublicQuestion[];
  attempts: Record<string, Attempt>;
  total: number;
};
const PUBLIC_LIST_COLUMNS =
  "id,banca,instituicao,ano,area,subject,statement,options,answer,images,image_presentation,tipo,tags,modalidade,especialidade_prova,subtipo_prova,instituicao_original,attention_required";

function publicQuestionsQuery(
  columns: "*" | "id" | typeof PUBLIC_LIST_COLUMNS,
  filters: PublicFilters,
  count?: "exact",
) {
  const expanded = withLegacyPublicTopicPairs(filters);
  filters = expanded;
  let query = supabase.from("public_questions").select(columns, count ? { count } : {});
  if (filters.area.length) query = query.in("area", filters.area);
  const quote = (value: string) => '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  const pairs = expanded.area_subject_pairs;
  const topicExpression = pairs?.length ? [
    "subject.in.(" + filters.subject.map(quote).join(",") + ")",
    ...pairs.map(pair => "and(area.eq." + quote(pair.area) + ",subject.eq." + quote(pair.subject) + ")"),
  ].join(",") : "";
  if (filters.subject.length && !topicExpression) query = query.in("subject", filters.subject);
  if (filters.banca.length) query = query.in("institution_filter", filters.banca);
  const modality = modalityOr(filters.modalidade ?? []);
  const expression = topicExpression && modality
    ? "and(or(" + topicExpression + "),or(" + modality + "))"
    : topicExpression || modality;
  if (expression) query = query.or(expression);
  if (filters.ano.length) query = query.in("ano", filters.ano.map(Number));
  if (filters.tipo.length) query = query.in("tipo", filters.tipo);
  if (filters.origem)
    query = query.filter(
      "public_question_origins",
      "cs",
      '{"' + filters.origem.replace(/["\\]/g, "\\$&") + '"}',
    );
  if (filters.tags.length) query = query.contains("tag_keys", publicTagArrayFilter(filters.tags));
  if (filters.q) query = query.eq("id", filters.q);
  const term = cleanSearch(filters.search);
  if (term.length >= 3) query = query.ilike("statement", `%${term}%`);
  return query;
}

const SELECTION_BATCH_SIZE = 500;
type SelectionAnswer = Pick<AnswerRow, "question_id" | "correct"> & { detail: unknown };

function publicOrder(query: ReturnType<typeof publicQuestionsQuery>, sort: PublicFilters["sort"]) {
  const column = sort.startsWith("ano-")
    ? "ano"
    : sort === "area"
      ? "area"
      : sort === "assunto"
        ? "subject"
        : sort === "instituicao"
          ? "institution_filter"
          : "created_at";
  // created_at is NOT NULL; use the existing (created_at DESC, id) index.
  // Explicit NULLS LAST on DESC prevents the index from satisfying the order.
  if (column === "created_at") return query.order("created_at", { ascending: false }).order("id");
  return query
    .order(column, {
      ascending: !["padrao", "ano-desc", "resp", "random"].includes(sort),
      nullsFirst: false,
    })
    .order("created_at", { ascending: false })
    .order("id");
}

function selectionMatchesStatus(filters: PublicFilters, answer?: SelectionAnswer) {
  switch (filters.status) {
    case "Todas":
      return true;
    case "Respondidas":
      return !!answer;
    case "Não respondidas":
      return !answer;
    case "Acertadas":
      return answer?.correct === true;
    case "Erradas":
      return answer?.correct === false;
    case "review": {
      if (!answer) return false;
      const detail = answer.detail;
      if (detail && typeof detail === "object" && !Array.isArray(detail) && "streak" in detail) {
        return detail["streak"] != null && Number(detail["streak"]) < filters.goal;
      }
      return answer.correct === false;
    }
  }
}

async function collectSelectionRows<T>(
  load: (after: string | undefined) => PromiseLike<{ data: T[] | null; error: unknown }>,
  idOf: (row: T) => string,
  signal: AbortSignal,
) {
  const rows: T[] = [];
  let after: string | undefined;
  while (true) {
    signal.throwIfAborted();
    const { data, error } = await load(after);
    signal.throwIfAborted();
    if (error || !data) throw error ?? new Error("Resposta vazia.");
    if (!data.length) return rows;
    rows.push(...data);
    after = idOf(data[data.length - 1]!);
  }
}

/** Read IDs only, using the same public filters as the paginated list. */
export async function fetchAllPublicSelectionIds(
  filters: PublicFilters,
  userId: string,
  signal: AbortSignal,
) {
  try {
    if (filters.sort === "random" || filters.sort === "resp" || filters.status !== "Todas") {
      await requirePublicTagFilters(filters.tags);
      // The advanced listing compares the year as text in PostgreSQL.
      if (filters.ano.length) {
        const ano = filters.ano.filter(
          (year) => String(Number(year)) === year && Number.isInteger(Number(year)),
        );
        if (!ano.length) return [];
        filters = { ...filters, ano };
      }
    }
    const [questions, answers] = await Promise.all([
      collectSelectionRows<{ id: string }>(
        (after) => {
          const query = publicQuestionsQuery("id", filters).order("id").limit(SELECTION_BATCH_SIZE);
          return (after ? query.gt("id", after) : query)
            .abortSignal(signal)
            .returns<{ id: string }[]>();
        },
        (row) => row.id,
        signal,
      ),
      filters.status === "Todas"
        ? []
        : collectSelectionRows<SelectionAnswer>(
            (after) => {
              const query = supabase
                .from("user_answers")
                .select("question_id,correct,detail")
                .eq("user_id", userId)
                .eq("bank", "public")
                .order("question_id")
                .limit(SELECTION_BATCH_SIZE);
              return (after ? query.gt("question_id", after) : query).abortSignal(signal);
            },
            (row) => row.question_id,
            signal,
          ),
    ]);
    const byQuestion = new Map(answers.map((answer) => [answer.question_id, answer]));
    return questions
      .filter((row) => selectionMatchesStatus(filters, byQuestion.get(row.id)))
      .map((row) => row.id);
  } catch (error) {
    if (signal.aborted) throw error;
    if (
      filters.tags.length &&
      error &&
      typeof error === "object" &&
      "code" in error &&
      "message" in error &&
      typeof error.code === "string" &&
      typeof error.message === "string" &&
      isMissingPublicTagSchema({ code: error.code, message: error.message })
    )
      throw new Error(PUBLIC_TAGS_UNAVAILABLE);
    if (error instanceof Error && error.message === PUBLIC_TAGS_UNAVAILABLE) throw error;
    throw new Error("Não foi possível selecionar todos os resultados. Tente novamente.");
  }
}

export async function fetchPublicExplanation(id: string, signal: AbortSignal) {
  const { data, error } = await supabase
    .from("public_questions")
    .select("explanation")
    .eq("id", id)
    .abortSignal(signal)
    .single();
  if (error || !data) throw new Error("Não foi possível carregar o comentário.");
  return data.explanation;
}

const publicNavigationKey = (userId?: string) => ["public-navigation", userId] as const;

const NAVIGATION_INDEX_BATCH = 50_000;
const LEGACY_NAVIGATION_INDEX_BATCH = 10_000;
type NavigationEntry = { id: string; correct: boolean | undefined };

/** A confirmed answer changes the icon, not the order, for unfiltered status.
 * Keep stable navigation entries available instead of re-downloading the entire
 * catalog after each answer. Results whose membership/order depends on answers
 * are still revalidated, as are requests that may have raced this write.
 */
export function updatePublicNavigationAfterAnswer(
  client: QueryClient,
  userId: string,
  questionId: string,
  correct: boolean | undefined,
) {
  if (correct === undefined) {
    void client.invalidateQueries({ queryKey: publicNavigationKey(userId) });
    return;
  }
  for (const [key, entries] of client.getQueriesData<NavigationEntry[]>({
    queryKey: publicNavigationKey(userId),
  })) {
    const filters = key[2] as PublicFilters | undefined;
    const stable = filters?.status === "Todas" && filters.sort !== "resp";
    if (!stable || !entries || client.getQueryState(key)?.fetchStatus === "fetching") {
      void client.invalidateQueries({ queryKey: key, exact: true });
      continue;
    }
    const index = entries.findIndex((entry) => entry.id === questionId);
    if (index >= 0 && entries[index]?.correct !== correct) {
      const next = [...entries];
      next[index] = { id: questionId, correct };
      client.setQueryData(key, next);
    }
    // Revalidate on re-entry to the screen, including changes from other devices.
    void client.invalidateQueries({ queryKey: key, exact: true, refetchType: "none" });
  }
}

export async function fetchPublicNavigation(
  filters: PublicFilters,
  userId: string,
  signal: AbortSignal,
): Promise<NavigationEntry[]> {
  await requirePublicOriginFilter(filters.origem, signal);
  const advanced =
    filters.sort === "random" || filters.sort === "resp" || filters.status !== "Todas";
  if (advanced) {
    await requirePublicTagFilters(filters.tags, signal);
    if (filters.ano.length) {
      const ano = filters.ano.filter(
        (year) => String(Number(year)) === year && Number.isInteger(Number(year)),
      );
      if (!ano.length) return [];
      filters = { ...filters, ano };
    }
    // The RPC compares the specific question as text.
    if (filters.q && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(filters.q)) return [];
  }

  // A scalar JSON response bypasses the per-table row limit without loading
  // statements, images, comments, or another account's answer history.
  // Preserve the original navigation as a rollout fallback only if the RPC
  // has not been installed yet; do not mask ordinary failures or partial data.
  signal.throwIfAborted();
  const queryFilters = withLegacyPublicTopicPairs(filters);
  const compactFilters = {
    ...queryFilters,
    ano: advanced ? filters.ano : filters.ano.map((year) => String(Number(year))),
    search: cleanSearch(queryFilters.search),
  };
  const compact: NavigationEntry[] = [];
  const seen = new Set<string>();
  for (;;) {
    const { data, error } = await supabase
      .rpc("public_question_navigation_index", {
        p_user_id: userId,
        p_filters: compactFilters,
        p_offset: compact.length,
        p_limit: NAVIGATION_INDEX_BATCH,
      })
      .abortSignal(signal);
    signal.throwIfAborted();
    if (error) {
      if (!compact.length && (error.code === "PGRST202" || error.code === "42883")) break;
      throw error;
    }
    const rows: unknown = data;
    if (!Array.isArray(rows) || rows.length > NAVIGATION_INDEX_BATCH)
      throw new Error("Índice de navegação inválido.");
    for (const row of rows) {
      if (
        !Array.isArray(row) ||
        row.length !== 2 ||
        typeof row[0] !== "string" ||
        (row[1] !== null && typeof row[1] !== "boolean") ||
        seen.has(row[0])
      ) {
        throw new Error("O índice mudou durante a leitura. Tente novamente.");
      }
      seen.add(row[0]);
      compact.push({ id: row[0], correct: row[1] === null ? undefined : row[1] });
    }
    // During rollout the older RPC silently caps requests at 10,000. Never
    // interpret a full legacy page as completion; preserve all matching IDs.
    if (rows.length < NAVIGATION_INDEX_BATCH && rows.length !== LEGACY_NAVIGATION_INDEX_BATCH)
      return compact;
  }

  async function readIds() {
    const ids: string[] = [];
    let total = 0;
    while (true) {
      const { data, error, count } = await publicOrder(
        publicQuestionsQuery("id", filters, ids.length === 0 ? "exact" : undefined),
        filters.sort,
      )
        .range(ids.length, ids.length + SELECTION_BATCH_SIZE - 1)
        .abortSignal(signal)
        .returns<{ id: string }[]>();
      signal.throwIfAborted();
      if (error || !data) throw error ?? new Error("Resposta vazia.");
      total = count ?? total;
      ids.push(...data.map((row) => row.id));
      if (!data.length || ids.length >= total) return ids;
    }
  }
  type NavigationAnswer = { question_id: string; correct: boolean; streak: string | null };
  const readAnswers = (withStreak?: boolean) =>
    collectSelectionRows<NavigationAnswer>(
      (after) => {
        const query = supabase
          .from("user_answers")
          .select("question_id,correct,streak:detail->>streak")
          .eq("user_id", userId)
          .eq("bank", "public")
          .order("question_id")
          .limit(SELECTION_BATCH_SIZE);
        if (withStreak === true) query.not("detail->streak", "is", null);
        if (withStreak === false) query.is("detail->streak", null);
        return (after ? query.gt("question_id", after) : query)
          .abortSignal(signal)
          .returns<NavigationAnswer[]>();
      },
      (row) => row.question_id,
      signal,
    );
  // In review, SQL treats an absent streak and an explicit JSON null differently.
  const [ids, answers] = await Promise.all([
    readIds(),
    readAnswers(filters.status === "review" ? false : undefined),
  ]);
  const byId = new Map<string, SelectionAnswer>(
    answers.map((row) => [row.question_id, { ...row, detail: null }]),
  );
  if (filters.status === "review")
    for (const row of await readAnswers(true))
      byId.set(row.question_id, { ...row, detail: { streak: row.streak } });
  const matching = ids.filter((id) => selectionMatchesStatus(filters, byId.get(id)));
  if (filters.sort === "resp") {
    matching.sort((a, b) => Number(byId.has(a)) - Number(byId.has(b)));
  } else if (filters.sort === "random") {
    const hashes = new Map(matching.map((id) => [id, md5(id + filters.seed)]));
    matching.sort((a, b) => hashes.get(a)!.localeCompare(hashes.get(b)!));
  }
  return matching.map((id) => ({ id, correct: byId.get(id)?.correct }));
}

export function usePublicNavigation(
  filters: PublicFilters,
  userId: string | undefined,
  enabled: boolean,
) {
  const allResults = { ...filters, page: 0 };
  return useQuery({
    queryKey: [...publicNavigationKey(userId), allResults],
    queryFn: ({ signal }) => fetchPublicNavigation(allResults, userId!, signal),
    enabled: !!userId && enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export async function fetchPublicPage(
  filters: PublicFilters,
  {
    signal,
    userId,
    deferComments = false,
  }: { signal?: AbortSignal; userId?: string; deferComments?: boolean } = {},
): Promise<PublicPage> {
  signal?.throwIfAborted();
  if (filters.status === "Todas" && filters.sort !== "random" && filters.sort !== "resp") {
    const readPage = (columns: "*" | typeof PUBLIC_LIST_COLUMNS) => {
      const query = publicOrder(publicQuestionsQuery(columns, filters, "exact"), filters.sort)
        .range(filters.page * PAGE_SIZE, (filters.page + 1) * PAGE_SIZE - 1)
        .returns<DbRow[]>();
      return signal ? query.abortSignal(signal) : query;
    };
    let deferred = deferComments;
    let result = await readPage(deferred ? PUBLIC_LIST_COLUMNS : "*");
    if (
      deferred &&
      result.error?.code === "42703" &&
      /\b(tags|image_presentation|attention_required)\b/.test(result.error.message)
    ) {
      deferred = false;
      result = await readPage("*");
    }
    signal?.throwIfAborted();
    const { data, error, count } = result;
    if (error && filters.tags.length && isMissingPublicTagSchema(error))
      throw new Error(PUBLIC_TAGS_UNAVAILABLE);
    if (error && error.code !== "PGRST103")
      throw new Error("Não foi possível carregar as questões. Tente novamente.");
    const rows = data ?? [];
    const attempts: Record<string, Attempt> = {};
    const modelIds = deferred
      ? rows.filter((r) => r.tipo === TIPO_DB.Discursivas).map((r) => r.id)
      : [];
    const answersQuery = supabase
      .from("user_answers")
      .select("*")
      .eq("bank", "public")
      .in(
        "question_id",
        rows.map((r) => r.id),
      )
      .limit(PAGE_SIZE);
    if (userId) answersQuery.eq("user_id", userId);
    const modelsQuery = supabase
      .from("public_questions")
      .select("id,explanation")
      .in("id", modelIds);
    const [answers, models] = await Promise.all([
      rows.length ? (signal ? answersQuery.abortSignal(signal) : answersQuery) : null,
      modelIds.length ? (signal ? modelsQuery.abortSignal(signal) : modelsQuery) : null,
    ]);
    signal?.throwIfAborted();
    if (answers?.error) throw new Error("Não foi possível carregar suas respostas.");
    if (models?.error) throw new Error("Não foi possível carregar as respostas modelo.");
    for (const a of answers?.data ?? []) attempts[a.question_id] = mapAttempt(a);
    const explanations = new Map(models?.data?.map((row) => [row.id, row.explanation]));
    let total = count ?? 0;
    if (error?.code === "PGRST103" && filters.page > 0) {
      const first = await fetchPublicPage(
        { ...filters, page: 0 },
        { ...(signal && { signal }), ...(userId && { userId }), deferComments },
      );
      total = first.total;
    }
    const questions = rows.map((row) => {
      if (!deferred) return mapPublicQuestion(row);
      if (row.tipo === TIPO_DB.Discursivas)
        return mapPublicQuestion({ ...row, explanation: explanations.get(row.id) ?? null });
      return { ...mapPublicQuestion(row), explanationDeferred: true as const };
    });
    return { questions, attempts, total };
  }
  // Advanced order/status runs in PostgreSQL. Data API never receives an unbounded bank read.
  await requirePublicOriginFilter(filters.origem, signal);
  await requirePublicTagFilters(filters.tags, signal);
  signal?.throwIfAborted();
  const query = supabase.rpc("public_questions_page", {
    p_filters: withLegacyPublicTopicPairs(filters),
    p_offset: filters.page * PAGE_SIZE,
    p_limit: PAGE_SIZE,
  });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  signal?.throwIfAborted();
  if (error) throw new Error("Não foi possível carregar as questões. Tente novamente.");
  const result = data as unknown as {
    rows: (DbRow & { saved_attempt: AnswerRow | null })[];
    total: number;
  };
  const attempts: Record<string, Attempt> = {};
  for (const r of result.rows) if (r.saved_attempt) attempts[r.id] = mapAttempt(r.saved_attempt);
  return { questions: result.rows.map(mapPublicQuestion), attempts, total: Number(result.total) };
}
export async function fetchQuestionsByIds(ids: string[]): Promise<PublicQuestion[]> {
  if (!ids.length) return [];
  if (ids.length > 200) throw new Error("Selecione até 200 questões.");
  const { data, error } = await supabase
    .from("public_questions")
    .select("*")
    .in("id", ids)
    .limit(200);
  if (error) throw new Error("Não foi possível carregar o simulado.");
  const byId = new Map((data ?? []).map((r) => [r.id, mapPublicQuestion(r)]));
  return ids.flatMap((id) => {
    const q = byId.get(id);
    return q ? [q] : [];
  });
}
async function requirePublicOriginFilter(origin: string | undefined, signal?: AbortSignal) {
  if (!origin) return;
  // An older JSON-RPC could silently ignore an unknown filter. Probe the computed field first.
  const probe = supabase
    .from("public_questions")
    .select("id")
    .filter("public_question_origins", "cs", '{"' + origin.replace(/["\\]/g, "\\$&") + '"}')
    .limit(0);
  const { error } = await (signal ? probe.abortSignal(signal) : probe);
  if (error)
    throw new Error("Não foi possível verificar o caderno específico. Atualize e tente novamente.");
}
async function requirePublicTagFilters(tags: string[], signal?: AbortSignal) {
  if (!tags.length) return;
  // Older RPCs accept the JSON filter object and silently ignore unknown keys.
  const query = supabase.rpc("search_public_tags" as never, { p_limit: 0 } as never);
  const { error } = await (signal ? query.abortSignal(signal) : query);
  if (!error) return;
  if (isMissingPublicTagSchema(error)) throw new Error(PUBLIC_TAGS_UNAVAILABLE);
  throw new Error("Não foi possível verificar o filtro de tags.");
}
export async function pickSimulado(filters: PublicFilters, n: number, unanswered = false) {
  await requirePublicOriginFilter(filters.origem);
  await requirePublicTagFilters(filters.tags);
  const { data, error } = await supabase.rpc("simulado_pick_ids", {
    p_filters: withLegacyPublicTopicPairs(filters),
    p_n: Math.min(200, Math.max(1, n)),
    p_unanswered: unanswered,
  });
  if (error) throw new Error("Não foi possível sortear as questões.");
  return fetchQuestionsByIds(data ?? []);
}
export function usePublicSimuladoTotal(filters: PublicFilters, enabled: boolean) {
  const { session } = useSession();
  return useQuery({
    queryKey: ["public-page", session?.user.id, "simulado-total", filters],
    enabled: !!session && enabled,
    staleTime: 60_000,
    queryFn: async () => {
      await requirePublicTagFilters(filters.tags);
      await requirePublicOriginFilter(filters.origem);
      const { data, error } = await supabase.rpc("public_questions_page", {
        p_filters: withLegacyPublicTopicPairs(filters),
        p_limit: 1,
      });
      if (error) throw new Error("Não foi possível contar as questões do simulado.");
      return Number((data as { total: number }).total);
    },
  });
}
export function usePublicStats() {
  const { session } = useSession();
  return useQuery({
    queryKey: ["public-stats", session?.user.id],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("public_bank_stats");
      if (error) throw new Error("Não foi possível carregar o desempenho.");
      return data as unknown as BankStats;
    },
    staleTime: 60_000,
  });
}
/** Reads only one page; mutations preserve the active question until navigation. */
/** Load only this page of a prefiltered review queue, keeping the caller's order. */
export async function fetchReadyReviewPage(
  ids: readonly string[],
  total: number,
  userId: string,
  signal: AbortSignal,
  deferComments = false,
): Promise<PublicPage> {
  if (!ids.length) return { questions: [], attempts: {}, total };
  const readRows = (columns: "*" | typeof PUBLIC_LIST_COLUMNS) =>
    supabase
      .from("public_questions")
      .select(columns)
      .in("id", ids)
      .abortSignal(signal)
      .returns<DbRow[]>();
  let deferred = deferComments;
  const [initialRows, answers] = await Promise.all([
    readRows(deferred ? PUBLIC_LIST_COLUMNS : "*"),
    supabase
      .from("user_answers")
      .select("*")
      .eq("user_id", userId)
      .eq("bank", "public")
      .in("question_id", ids)
      .abortSignal(signal),
  ]);
  let rows = initialRows;
  signal.throwIfAborted();
  if (
    deferred &&
    rows.error?.code === "42703" &&
    /\b(tags|image_presentation|attention_required)\b/.test(rows.error.message)
  ) {
    deferred = false;
    rows = await readRows("*");
  }
  if (rows.error || answers.error)
    throw new Error("Não foi possível carregar as questões da revisão. Tente novamente.");
  const modelIds = deferred
    ? (rows.data ?? []).filter((r) => r.tipo === TIPO_DB.Discursivas).map((r) => r.id)
    : [];
  const models = modelIds.length
    ? await supabase
        .from("public_questions")
        .select("id,explanation")
        .in("id", modelIds)
        .abortSignal(signal)
    : null;
  signal.throwIfAborted();
  if (models?.error) throw new Error("Não foi possível carregar as respostas modelo.");
  const explanations = new Map(models?.data?.map((row) => [row.id, row.explanation]));
  const byId = new Map(
    (rows.data ?? []).map((row) => {
      const question = !deferred
        ? mapPublicQuestion(row)
        : row.tipo === TIPO_DB.Discursivas
          ? mapPublicQuestion({ ...row, explanation: explanations.get(row.id) ?? null })
          : { ...mapPublicQuestion(row), explanationDeferred: true as const };
      return [row.id, question] as const;
    }),
  );
  const attempts = Object.fromEntries(
    (answers.data ?? []).map((row) => [row.question_id, mapAttempt(row)]),
  );
  return { questions: ids.flatMap((id) => byId.get(id) ?? []), attempts, total };
}

export function usePublicQuestionMeta() {
  const uid = useSession().session?.user.id;
  return useQuery({
    queryKey: ["public-meta", uid],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_public_filter_meta");
      if (error) throw new Error("Não foi possível carregar os filtros.");
      return (data ?? []) as unknown as Meta[];
    },
    staleTime: 10 * 60_000,
  });
}

export function usePublicBank(
  input: Partial<PublicFilters> = {},
  enabled = true,
  readyIds?: readonly string[],
  deferComments = false,
) {
  const { session, accountVersion } = useSession();
  const uid = session?.user.id;
  const activeVersion = useRef(accountVersion);
  activeVersion.current = accountVersion;
  const filters = parsePublicSearch(input);
  const qc = useQueryClient();
  const readyPageIds = readyIds?.slice(filters.page * PAGE_SIZE, (filters.page + 1) * PAGE_SIZE);
  const query = useQuery({
    queryKey: readyPageIds
      ? ["public-page", uid, filters, "ready", readyIds?.length, readyPageIds, deferComments]
      : ["public-page", uid, filters, deferComments],
    queryFn: ({ signal }) =>
      readyPageIds && uid
        ? fetchReadyReviewPage(readyPageIds, readyIds?.length ?? 0, uid, signal, deferComments)
        : fetchPublicPage(filters, { signal, ...(uid && { userId: uid }), deferComments }),
    enabled: !!uid && enabled,
    placeholderData: (previous, query) =>
      query?.queryKey[1] === uid ? keepPreviousData(previous) : undefined,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const meta = usePublicQuestionMeta();
  const roles = useAdminRole();
  const stats = usePublicStats();
  const [overrides, setOverrides] = useState<{
    version: number;
    items: Record<string, Attempt | null>;
  }>({
    version: accountVersion,
    items: {},
  });
  const local: Record<string, Attempt | null> =
    overrides.version === accountVersion ? overrides.items : {};
  const attempts: Record<string, Attempt> = { ...(query.data?.attempts ?? {}) };
  for (const [id, a] of Object.entries(local)) {
    if (a) attempts[id] = a;
    else delete attempts[id];
  }
  const attemptsRef = useRef(attempts);
  attemptsRef.current = attempts;
  const setS = (
    update: (s: { attempts: Record<string, Attempt> }) => { attempts: Record<string, Attempt> },
  ) => {
    if (accountVersion !== activeVersion.current) return;
    const before = attemptsRef.current;
    const next = update({ attempts: before });
    // Não esconder alterações feitas no celular em outras questões desta página.
    setOverrides((prev) => {
      const items = prev.version === accountVersion ? { ...prev.items } : {};
      for (const id of new Set([...Object.keys(before), ...Object.keys(next.attempts)])) {
        if (before[id] !== next.attempts[id]) items[id] = next.attempts[id] ?? null;
      }
      return { version: accountVersion, items };
    });
    attemptsRef.current = next.attempts;
  };
  const load = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["public-page", uid] }),
      qc.invalidateQueries({ queryKey: publicNavigationKey(uid) }),
      qc.invalidateQueries({ queryKey: ["public-question-explanation", uid] }),
      qc.invalidateQueries({ queryKey: ["public-meta", uid] }),
      qc.invalidateQueries({ queryKey: ["canonical-taxonomy", 2] }),
      qc.invalidateQueries({ queryKey: ["incidence-version", uid] }),
      qc.invalidateQueries({ queryKey: ["public-stats", uid] }),
      qc.invalidateQueries({ queryKey: ["public-tags", uid] }),
      qc.invalidateQueries({ queryKey: publicReviewKey(uid) }),
      qc.invalidateQueries({ queryKey: dashboardPublicEventsKey(uid) }),
    ]);
  }, [qc, uid]);
  useEffect(() => {
    if (
      !enabled ||
      !uid ||
      readyIds !== undefined ||
      !query.data ||
      (filters.page + 1) * PAGE_SIZE >= query.data.total ||
      query.isPlaceholderData
    )
      return;
    const next = { ...filters, page: filters.page + 1 };
    const queryKey = ["public-page", uid, next, deferComments];
    void qc.prefetchQuery({
      queryKey,
      queryFn: ({ signal }) => fetchPublicPage(next, { signal, userId: uid, deferComments }),
      staleTime: 60_000,
    });
    return () => {
      const prefetch = qc.getQueryCache().find({ queryKey, exact: true });
      if (!prefetch?.getObserversCount()) void qc.cancelQueries({ queryKey, exact: true });
    };
  }, [
    enabled,
    uid,
    readyIds,
    query.data,
    query.isPlaceholderData,
    JSON.stringify(filters),
    qc,
    deferComments,
  ]);
  const answer = useCallback(
    async (q: PublicQuestion, selected: string, response?: string, ms?: number) => {
      if (!uid || activeVersion.current !== accountVersion)
        throw new Error("Entre na conta para responder.");
      const shared = sharedAttemptEnabled(q.tipo);
      const previous = attemptsRef.current[q.id];
      const at = Date.now();
      const gapH = getReviewCfg().gapH;
      const g = grade(q, selected);
      const st = nextStreak(attemptsRef.current[q.id], g.correct, gapH, at);
      const d = {
        ...(g.total ? { hits: g.hits, total: g.total } : {}),
        ...st,
        ...(ms ? { ms } : {}),
        hist: pushHist(attemptsRef.current[q.id], {
          at,
          c: g.correct,
          s: selected,
          ...(ms ? { ms } : {}),
        }),
      };
      const detail = Object.keys(d).length ? d : null;
      const optimistic: Attempt = {
        selected,
        correct: g.correct,
        result: g.result,
        at,
        ...(detail ?? {}),
        ...(response ? { response } : {}),
      };
      setS((p) => ({ ...p, attempts: { ...p.attempts, [q.id]: optimistic } }));
      let confirmedCorrect: boolean | undefined;
      if (shared) {
        try {
          await recordSharedAttempt({
            userId: uid,
            bank: "public",
            questionId: q.id,
            selected,
            at,
            ms,
            gapH,
            type: q.tipo,
            response,
          });
        } catch (error) {
          if (
            activeVersion.current === accountVersion &&
            attemptsRef.current[q.id] === optimistic
          ) {
            const attempts = { ...attemptsRef.current };
            if (previous) attempts[q.id] = previous;
            else delete attempts[q.id];
            setS(() => ({ attempts }));
          }
          throw error;
        }
        const saved = await readSharedAttempt(uid, "public", q.id);
        if (activeVersion.current !== accountVersion || attemptsRef.current[q.id] !== optimistic)
          return;
        if (saved) {
          confirmedCorrect = saved.correct;
          setS((p) => ({ attempts: { ...p.attempts, [q.id]: saved } }));
        }
      } else {
        const { error } = await supabase.from("user_answers").upsert(
          {
            question_id: q.id,
            bank: "public",
            selected,
            correct: g.correct,
            result: g.result,
            response: response ?? null,
            detail,
            answered_at: new Date().toISOString(),
          },
          { onConflict: "user_id,question_id,bank" },
        );
        if (error) throw new Error("Não foi possível salvar a resposta.");
        confirmedCorrect = g.correct;
      }
      qc.invalidateQueries({ queryKey: ["public-stats", uid] });
      void qc.invalidateQueries({ queryKey: dashboardPublicEventsKey(uid) });
      if (shared) {
        void qc.invalidateQueries({ queryKey: publicReviewKey(uid) });
        void qc.invalidateQueries({ queryKey: ["public-page", uid], refetchType: "none" });
        updatePublicNavigationAfterAnswer(qc, uid, q.id, confirmedCorrect);
        return;
      }
      // Update the ranking for the question just saved without rereading all answers.
      for (let goal = 1; goal <= 5; goal++) {
        const key = [...publicReviewKey(uid), goal] as const;
        if (!qc.getQueryState(key)) continue;
        if (qc.getQueryState(key)?.fetchStatus === "fetching") {
          void qc.invalidateQueries({ queryKey: key, exact: true });
          continue;
        }
        qc.setQueryData<PublicReviewTopic[]>(key, (current) => {
          if (!current) return current;
          const remaining = current.filter(({ id }) => id !== q.id);
          const pending = st.streak === undefined ? !g.correct : st.streak < goal;
          if (!pending) return remaining;
          const topic = { id: q.id, area: q.area, subject: q.subject };
          return [
            ...remaining,
            st.streakAt === undefined ? topic : { ...topic, cooldownStart: st.streakAt },
          ];
        });
      }
      // Mark pages stale without refetching: answered questions stay in place.
      qc.invalidateQueries({ queryKey: ["public-page", uid], refetchType: "none" });
      updatePublicNavigationAfterAnswer(qc, uid, q.id, confirmedCorrect);
    },
    [qc, uid, accountVersion],
  );
  const reset = useCallback(
    async (ids?: string[]) => {
      let qy = supabase.from("user_answers").delete().eq("bank", "public");
      if (ids) qy = qy.in("question_id", ids);
      const { error } = await qy;
      if (error) throw new Error("Não foi possível resetar o progresso.");
      qc.invalidateQueries({ queryKey: ["public-stats", uid] });
      void qc.invalidateQueries({ queryKey: dashboardPublicEventsKey(uid) });
      qc.invalidateQueries({ queryKey: publicReviewKey(uid) });
      qc.invalidateQueries({ queryKey: ["public-page", uid], refetchType: "none" });
      void qc.invalidateQueries({ queryKey: publicNavigationKey(uid) });
      setS((p) => {
        if (!ids) return { ...p, attempts: {} };
        const a = { ...p.attempts };
        ids.forEach((i) => delete a[i]);
        return { ...p, attempts: a };
      });
    },
    [qc, uid, accountVersion],
  );
  const save = useCallback(
    async (input: PublicInput, id?: string) => {
      const row = {
        area: input.area || "Geral",
        subject: input.subject,
        statement: input.statement,
        options: input.options,
        answer: input.answer ?? "",
        explanation: input.explanation,
        instituicao: input.instituicao,
        ...(input.modalidade === undefined ? {} : { modalidade: input.modalidade }),
        ...(input.especialidade_prova === undefined
          ? {}
          : { especialidade_prova: input.especialidade_prova }),
        ...(input.subtipo_prova === undefined ? {} : { subtipo_prova: input.subtipo_prova }),
        ...(input.instituicao_original === undefined
          ? {}
          : { instituicao_original: input.instituicao_original }),
        ano: input.ano,
        images: input.images,
        ...(input.imagePresentation === undefined
          ? {}
          : {
              image_presentation:
                parseQuestionImagePresentation(input.imagePresentation, input.images.length) ?? {},
            }),
        ...(input.tags === undefined ? {} : { tags: input.tags }),
        tipo: TIPO_DB[questionType(input)],
      };
      const { error } = id
        ? await supabase
            .from("public_questions")
            .update(row as never)
            .eq("id", id)
        : await supabase.from("public_questions").insert(row as never);
      if (error && isMissingPublicTagSchema(error)) throw new Error(PUBLIC_TAGS_UNAVAILABLE);
      if (error?.code === "23514" && error.message.includes("tag")) throw new Error(error.message);
      if (error)
        throw new Error(
          "Não foi possível salvar (apenas administradores podem alterar o banco público).",
        );
      await load();
    },
    [load],
  );
  const saveMany = useCallback(
    async (inputs: PublicInput[], { refresh = true } = {}) => {
      try {
        await insertPublicQuestions(inputs);
      } finally {
        if (refresh) await load();
      }
    },
    [load],
  );
  const remove = useCallback(
    async (id: string) => {
      const { error } = await supabase.from("public_questions").delete().eq("id", id);
      if (error) throw new Error("Não foi possível excluir.");
      await load();
    },
    [load],
  );

  const updateMany = useCallback(
    async (
      ids: string[],
      patch: ExamTaxonomy & {
        area?: string;
        subject?: string;
        instituicao?: string | null;
        ano?: number | null;
      },
    ) => {
      const { error } = await supabase.from("public_questions").update(patch).in("id", ids);
      if (error) throw error;
      await load();
    },
    [load],
  );

  const removeMany = useCallback(
    async (ids: string[]) => {
      const { error } = await supabase.from("public_questions").delete().in("id", ids);
      if (error) throw error;
      await load();
    },
    [load],
  );

  const setAttention = useCallback(
    async (id: string, required: boolean) => {
      if (!uid || !roles.data) throw new Error("Apenas administradores podem sinalizar questões.");
      const { data, error } = await supabase.rpc("set_public_question_attention", {
        p_id: id,
        p_attention: required,
      });
      if (error || typeof data !== "boolean") throw error ?? new Error("Resposta inválida.");
      if (accountVersion !== activeVersion.current) return;
      await qc.cancelQueries({ queryKey: ["public-page", uid] });
      if (accountVersion !== activeVersion.current) return;
      qc.setQueriesData<PublicPage>({ queryKey: ["public-page", uid] }, (page) => {
        if (!page || !page.questions.some((q) => q.id === id)) return page;
        return {
          ...page,
          questions: page.questions.map((q) =>
            q.id === id ? { ...q, attention_required: data } : q,
          ),
        };
      });
      // Refresh the current page (including advanced lists), without refetching any other question-specific resources.
      void qc.invalidateQueries({ queryKey: ["public-page", uid] });
    },
    [accountVersion, qc, roles.data, uid],
  );
  return {
    ready: !enabled || !!query.data,
    isAdmin: roles.data ?? false,
    questions: query.data?.questions ?? [],
    attempts,
    total: query.data?.total ?? 0,
    meta: meta.data ?? [],
    stats: stats.data,
    statsLoading: stats.isLoading,
    statsError: stats.isError && !stats.data,
    isFetching: query.isFetching,
    isPlaceholderData: query.isPlaceholderData,
    error: query.error ?? (readyIds === undefined ? meta.error : null),
    retry: query.refetch,
    refreshAfterImport: load,
    answer,
    reset,
    save,
    saveMany,
    remove,
    updateMany,
    removeMany,
    setAttention,
  };
}
