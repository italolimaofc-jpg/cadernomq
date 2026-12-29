import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { notebookQueryKey, type NotebookBank } from "@/lib/notebooks";
import { cleanSearch, type PublicFilters } from "@/lib/public-query";
import { expandLegacyPublicTopics, supplementalLegacyPublicTopicPairs, type PublicTopicPair } from "@/lib/public-taxonomy";
import { TIPO_DB, type QType } from "@/lib/store";

export const NOTEBOOK_BATCH_PAGE_SIZE = 20;

export const notebookProgressLabels = {
  unanswered: "Não respondidas",
  answered: "Respondidas",
  right: "Acertadas",
  incorrect: "Erradas",
  partial: "Parciais",
} as const;

export const notebookQuestionTypes = Object.fromEntries(
  Object.entries(TIPO_DB).map(([label, value]) => [value, label]),
) as Record<string, string>;

export const notebookBankLabels: Record<NotebookBank, string> = {
  public: "Banco Público",
  private: "Meu Banco",
};

type BatchFilterValues = {
  banks?: NotebookBank[];
  areas?: string[];
  subjects?: string[];
  area_subject_pairs?: PublicTopicPair[];
  institutions?: string[];
  years?: string[];
  difficulties?: string[];
  tags?: string[];
  requiredTags?: string[];
  modalidade?: string[];
  origem?: string;
  statuses?: string[];
  sources?: string[];
  types?: string[];
  images?: boolean;
  comments?: boolean;
  yearFrom?: number;
  yearTo?: number;
  search?: string;
  questionId?: string;
  reviewGoal?: number;
};
export type BatchFilters = { [K in keyof BatchFilterValues]?: BatchFilterValues[K] | undefined };

export type BatchSelection = {
  mode: "manual" | "all" | "quantity" | "random";
  keys: string[];
  quantity?: number | undefined;
  priority?: "unanswered" | "incorrect" | "both" | undefined;
  seed?: string | undefined;
};

export type BatchTarget = { notebookId: string | null; remove: boolean };
export type BatchPlan = BatchTarget & { filters: BatchFilters; selection: BatchSelection };
export type BatchRequest = BatchPlan & {
  newName: string | null;
  operationId: string;
  token: string;
  confirmed: boolean;
};

const facetsSchema = z.object({
  areas: z.array(z.string()),
  subjects: z.array(z.object({ area: z.string(), subject: z.string() })),
  institutions: z.array(z.string()),
  years: z.array(z.coerce.string()),
  difficulties: z.array(z.string()),
  tags: z.array(z.string()),
  sources: z.array(z.string()),
});

const rowSchema = z.object({
  bank: z.enum(["public", "private"]),
  id: z.string(),
  area: z.string(),
  subject: z.string(),
  institution: z.string().nullable(),
  year: z.number().nullable(),
  source: z.string().nullable(),
  progress: z.enum(["unanswered", "right", "wrong", "partial"]),
  existing: z.boolean(),
  selected: z.boolean(),
  excerpt: z.string(),
});
const previewSchema = z.object({
  total: z.number().int().nonnegative(),
  selected: z.number().int().nonnegative(),
  existing: z.number().int().nonnegative(),
  token: z.string(),
  rows: z.array(rowSchema),
});
const resultSchema = z.object({ notebookId: z.string(), affected: z.number().int().nonnegative() });

export type BatchRow = z.infer<typeof rowSchema>;
export type BatchFacets = z.infer<typeof facetsSchema>;

export function batchFilters(filters: BatchFilters): BatchFilters {
  // Recompute from visible selections at every preview/apply. A changed
  // area or subject must never leave an invisible stale supplemental pair.
  const { area_subject_pairs: _ignored, ...base } = filters;
  const pairs = (!base.banks?.length || base.banks.includes("public"))
    ? supplementalLegacyPublicTopicPairs(base.areas ?? [], base.subjects ?? [])
    : [];
  return Object.fromEntries(Object.entries({ ...base, area_subject_pairs: pairs }).filter(([, value]) =>
    value !== undefined && (Array.isArray(value) ? value.length > 0 : value !== ""),
  ));
}

export function publicNotebookFilters(filters: PublicFilters): BatchFilters {
  const statuses: Partial<Record<PublicFilters["status"], string>> = {
    Respondidas: "answered",
    "Não respondidas": "unanswered",
    Acertadas: "right",
    Erradas: "incorrect",
  };
  const status = statuses[filters.status];
  const expanded = expandLegacyPublicTopics(filters);
  const search = cleanSearch(expanded.search).replace(/\\/g, " ").trim();
  const subjects = filters.subject.length
    ? filters.subject
    : expanded.subject.length && !expanded.search ? [filters.search.trim()] : [];
  return batchFilters({
    banks: ["public"],
    areas: filters.area,
    subjects,
    institutions: filters.banca,
    years: filters.ano.filter(year => /^\d{1,4}$/.test(year)),
    types: filters.tipo,
    requiredTags: filters.tags,
    modalidade: filters.modalidade,
    origem: filters.origem,
    statuses: status ? [status] : [],
    questionId: /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(filters.q) ? filters.q : undefined,
    search: search.length >= 3 ? search : undefined,
    reviewGoal: filters.status === "review" ? filters.goal : undefined,
  });
}

export function privateNotebookFilters(area: string, subjects: string[], types: string[], status: string): BatchFilters {
  return batchFilters({
    banks: ["private"],
    areas: area === "Todos" ? [] : [area],
    subjects,
    types: types.map(type => TIPO_DB[type as QType]).filter(Boolean),
    statuses: status === "Todas" ? [] : [status === "Respondidas" ? "answered" : "unanswered"],
  });
}

export function batchQuestionKey(bank: NotebookBank, id: string) {
  return bank + ":" + id;
}

export function batchNeedsConfirmation(remove: boolean, filters: BatchFilters, total: number, selected: number) {
  return remove || (total > 0 && total === selected && Object.keys(filters).every(key => key === "banks"));
}

export class NotebookBatchError extends Error {
  constructor(message: string, readonly retryable = false, readonly stale = false) {
    super(message);
  }
}

type BatchRpc = "notebook_batch_facets" | "notebook_batch_preview" | "notebook_batch_apply";
async function request(name: BatchRpc, params: object, signal?: AbortSignal) {
  const rpc = supabase.rpc(name as never, params as never);
  const { data, error } = await (signal ? rpc.abortSignal(signal) : rpc);
  if (!error) return data as unknown;
  if (error.code === "40001") {
    throw new NotebookBatchError("A seleção mudou. Confira a prévia atualizada e tente de novo.", false, true);
  }
  if (error.code === "23505") throw new NotebookBatchError("Já existe um caderno com esse nome.");
  if (["42501", "23503"].includes(error.code)) {
    throw new NotebookBatchError("O caderno ou uma das questões está indisponível para esta conta.");
  }
  if (["PGRST202", "42883"].includes(error.code)) {
    throw new NotebookBatchError("A seleção em lote ainda está indisponível no banco de dados.");
  }
  if (["22023", "23514"].includes(error.code)) {
    throw new NotebookBatchError("Confira os filtros, a seleção e o caderno de destino.");
  }
  throw new NotebookBatchError("A operação não pôde ser confirmada. Verifique a conexão e tente de novo.", true);
}

const targetParams = (userId: string, target: BatchTarget) => ({
  p_user_id: userId,
  p_notebook_id: target.notebookId,
  p_remove: target.remove,
});
const planParams = (userId: string, plan: BatchPlan) => ({
  ...targetParams(userId, plan),
  p_filters: plan.filters,
  p_selection: plan.selection,
});

export function useNotebookBatchFacets(userId: string, target: BatchTarget, banks: NotebookBank[]) {
  return useQuery({
    queryKey: [...notebookQueryKey(userId), "batch-facets", target.remove ? target.notebookId : null, banks],
    queryFn: async ({ signal }) => facetsSchema.parse(await request("notebook_batch_facets", {
      ...targetParams(userId, { ...target, notebookId: target.remove ? target.notebookId : null }),
      p_banks: banks,
    }, signal)),
    staleTime: 30_000,
    gcTime: 60_000,
    retry: false,
  });
}

export function useNotebookBatchPreview(userId: string, plan: BatchPlan, page: number, enabled: boolean) {
  return useQuery({
    queryKey: [...notebookQueryKey(userId), "batch-preview", plan, page],
    queryFn: async ({ signal }) => previewSchema.parse(await request("notebook_batch_preview", {
      ...planParams(userId, plan), p_page: page,
    }, signal)),
    enabled,
    gcTime: 60_000,
    retry: false,
  });
}

export function useApplyNotebookBatch(userId: string) {
  const client = useQueryClient();
  return async (batch: BatchRequest) => {
    const result = resultSchema.safeParse(await request("notebook_batch_apply", {
      ...planParams(userId, batch),
      p_new_name: batch.newName,
      p_operation_id: batch.operationId,
      p_token: batch.token,
      p_confirmed: batch.confirmed,
    }));
    if (!result.success) {
      throw new NotebookBatchError("A operação não pôde ser confirmada. Tente novamente.", true);
    }
    void client.invalidateQueries({ queryKey: notebookQueryKey(userId) });
    return result.data;
  };
}
