import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type NotebookBank = "public" | "private";
export type NotebookQuestionRef = { bank: NotebookBank; questionId: string };
export type Notebook = { id: string; name: string; isDefault: boolean; questions: NotebookQuestionRef[] };
export type NotebookSummary = Omit<Notebook, "questions"> & {
  questionCount: number;
  coverRevision: string | null;
};
export type NotebookDetail = Notebook & Pick<NotebookSummary, "coverRevision">;
export type NotebookCoverChange = { mime: string; base64: string } | null | undefined;

export function notebookSearch(value: string) {
  return value.trim().normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
}

export function questionCountLabel(count: number) {
  return count + (count === 1 ? " questão" : " questões");
}

export function sameNotebookQuestion(a: NotebookQuestionRef, b: NotebookQuestionRef) {
  return a.bank === b.bank && a.questionId === b.questionId;
}

export function notebookName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

export function validNotebookName(value: string) {
  const name = notebookName(value);
  if (!name || [...name].length > 60) throw new Error("Informe um nome de 1 a 60 caracteres.");
  if (name.toLocaleLowerCase("pt-BR") === "questões salvas") {
    throw new Error("Esse nome é reservado ao caderno padrão.");
  }
  return name;
}

export function notebookBatchRows(userId: string, notebookId: string, bank: NotebookBank, ids: readonly string[]) {
  const column = bank === "public" ? "public_question_id" : "private_question_id";
  return {
    onConflict: `notebook_id,${column}`,
    rows: [...new Set(ids)].map(id => ({ user_id: userId, notebook_id: notebookId, [column]: id })),
  };
}

export const notebookQueryKey = (userId: string) => ["question-notebooks", userId] as const;
export const notebookCommunityKey = (userId: string) => ["notebook-community", userId] as const;
const invalidPayload = () => new Error("Não foi possível carregar os cadernos da sua conta.");

function parseQuestionRefs(data: unknown[]): NotebookQuestionRef[] {
  const keys = new Set<string>();
  return data.map(ref => {
    if (!ref || typeof ref !== "object" || !("bank" in ref) || !("questionId" in ref) ||
        (ref.bank !== "public" && ref.bank !== "private") ||
        typeof ref.questionId !== "string" || !ref.questionId) throw invalidPayload();
    const key = ref.bank + ":" + ref.questionId;
    if (keys.has(key)) throw invalidPayload();
    keys.add(key);
    return { bank: ref.bank, questionId: ref.questionId };
  });
}

export function parseNotebookPayload(data: unknown): Notebook[] {
  if (!Array.isArray(data)) throw invalidPayload();
  const ids = new Set<string>();
  const result: Notebook[] = [];
  for (const row of data) {
    if (!row || typeof row.id !== "string" || !row.id || ids.has(row.id) ||
        typeof row.name !== "string" || !row.name || typeof row.isDefault !== "boolean" || !Array.isArray(row.questions)) {
      throw invalidPayload();
    }
    ids.add(row.id);
    result.push({ id: row.id, name: row.name, isDefault: row.isDefault, questions: parseQuestionRefs(row.questions) });
  }
  if (result.filter(row => row.isDefault).length !== 1) throw invalidPayload();
  return result;
}

function parseCard(data: unknown): Omit<NotebookSummary, "questionCount"> {
  if (!data || typeof data !== "object" ||
      !("id" in data) || typeof data.id !== "string" || !data.id ||
      !("name" in data) || typeof data.name !== "string" || !data.name ||
      !("isDefault" in data) || typeof data.isDefault !== "boolean" ||
      !("coverRevision" in data) || (data.coverRevision !== null && typeof data.coverRevision !== "string")) {
    throw invalidPayload();
  }
  return { id: data.id, name: data.name, isDefault: data.isDefault, coverRevision: data.coverRevision };
}

function parseGallery(data: unknown): NotebookSummary[] {
  if (!Array.isArray(data)) throw invalidPayload();
  return data.map(row => {
    const card = parseCard(row);
    if (!Number.isSafeInteger(row.questionCount) || row.questionCount < 0) throw invalidPayload();
    return { ...card, questionCount: row.questionCount };
  });
}

// The SQL migration owns the RPC signatures. Generated Supabase types update with the backend.
type NotebookRpc = "notebook_list" | "notebook_create" | "notebook_delete" | "notebook_set_question" |
  "notebook_gallery" | "notebook_detail" | "notebook_cover" | "notebook_save_card" |
  "notebook_publication_status" | "notebook_publish" | "notebook_unpublish" |
  "notebook_community_catalog" | "notebook_community_preview" | "notebook_community_cover" | "notebook_community_copy";

export async function notebookRpc(name: NotebookRpc, userId: string, args: Record<string, string | boolean | number | null> = {}, signal?: AbortSignal) {
  const request = supabase.rpc(name as never, { p_user_id: userId, ...args } as never);
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) {
    if (error.code === "P0002") throw new Error("Caderno indisponível na Comunidade.");
    if (error.code === "40001") throw new Error("O caderno ou a publicação mudou. Confira os dados atualizados.");
    if (error.code === "23505") throw new Error("Já existe um caderno com esse nome.");
    if (name === "notebook_save_card" && ["22023", "23514"].includes(error.code)) {
      throw new Error("Confira o nome e escolha uma imagem PNG, JPEG ou WebP válida de até 2 MB.");
    }
    if (error.code === "42501" || error.code === "23503") {
      throw new Error("Não foi possível acessar este caderno ou questão com sua conta.");
    }
    throw new Error("Não foi possível sincronizar seus cadernos. Verifique a conexão e tente de novo.");
  }
  return data as unknown;
}

export function useNotebookGallery(userId: string, enabled = true) {
  return useQuery({
    queryKey: [...notebookQueryKey(userId), "gallery"],
    enabled,
    queryFn: async ({ signal }) => parseGallery(await notebookRpc("notebook_gallery", userId, {}, signal)),
    staleTime: 30_000,
    retry: false,
  });
}

export function useNotebookDetail(userId: string, id: string) {
  return useQuery({
    queryKey: [...notebookQueryKey(userId), "detail", id],
    queryFn: async ({ signal }): Promise<NotebookDetail | null> => {
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return null;
      const row = await notebookRpc("notebook_detail", userId, { p_notebook_id: id }, signal);
      if (row === null) return null;
      const card = parseCard(row);
      if (typeof row !== "object" || !row || !("questions" in row) || !Array.isArray(row.questions)) {
        throw invalidPayload();
      }
      return { ...card, questions: parseQuestionRefs(row.questions) };
    },
    staleTime: 30_000,
    retry: false,
  });
}

export function notebookCoverSource(image: unknown) {
  return typeof image === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(image) ? image : null;
}

export function useNotebookCover(userId: string, id: string, revision: string | null) {
  return useQuery({
    queryKey: ["question-notebook-cover", userId, id, revision],
    enabled: !!revision,
    queryFn: async ({ signal }) => notebookCoverSource(await notebookRpc("notebook_cover", userId, {
      p_notebook_id: id, p_revision: revision,
    }, signal)),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function useNotebooks(userId: string) {
  return useQuery({
    queryKey: notebookQueryKey(userId),
    queryFn: async ({ signal }) => parseNotebookPayload(await notebookRpc("notebook_list", userId, {}, signal)),
    enabled: !!userId,
    staleTime: 30_000,
    gcTime: 60_000,
    refetchOnWindowFocus: "always",
    retry: false,
  });
}

export function useNotebookActions(userId: string) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: notebookQueryKey(userId) });
  return {
    create: async (value: string, question?: NotebookQuestionRef) => {
      const id = await notebookRpc("notebook_create", userId, {
        p_name: validNotebookName(value),
        ...(question ? { p_bank: question.bank, p_question_id: question.questionId } : {}),
      });
      if (typeof id !== "string" || !id) throw invalidPayload();
      await refresh();
      return id;
    },
    saveCard: async (id: string | null, name: string | null, cover: NotebookCoverChange) => {
      const savedId = await notebookRpc("notebook_save_card", userId, {
        p_notebook_id: id,
        p_name: name === null ? null : validNotebookName(name),
        p_change_cover: cover !== undefined,
        p_cover_mime: cover?.mime ?? null,
        p_cover_base64: cover?.base64 ?? null,
      });
      if (typeof savedId !== "string" || !savedId) throw invalidPayload();
      await refresh();
      return savedId;
    },
    remove: async (id: string) => {
      await notebookRpc("notebook_delete", userId, { p_notebook_id: id });
      await Promise.all([refresh(), client.invalidateQueries({ queryKey: notebookCommunityKey(userId) })]);
    },
    saveQuestions: async (id: string, bank: NotebookBank, questionIds: readonly string[]) => {
      const { rows, onConflict } = notebookBatchRows(userId, id, bank, questionIds);
      if (!rows.length) return;
      // Bound request size for whole-bank selections; existing links stay unchanged on retry.
      const batchSize = 500;
      for (let offset = 0; offset < rows.length; offset += batchSize) {
        const { error } = await supabase.from("question_notebook_items" as never)
          .upsert(rows.slice(offset, offset + batchSize) as never, { onConflict, ignoreDuplicates: true });
        if (!error) continue;
        if (offset > 0) {
          await refresh();
          throw new Error("Parte da seleção foi salva. Tente novamente para concluir, sem duplicar questões.");
        }
        if (error.code === "42501" || error.code === "23503") {
          throw new Error("O caderno ou uma das questões não está mais disponível. Confira a seleção e tente de novo.");
        }
        throw new Error("Não foi possível salvar a seleção. Tente novamente.");
      }
      await refresh();
    },
    setQuestion: async (id: string, ref: NotebookQuestionRef, saved: boolean) => {
      await notebookRpc("notebook_set_question", userId, {
        p_notebook_id: id, p_bank: ref.bank, p_question_id: ref.questionId, p_saved: saved,
      });
      await refresh();
    },
  };
}
