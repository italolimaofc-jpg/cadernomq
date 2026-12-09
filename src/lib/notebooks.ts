import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type NotebookBank = "public" | "private";
export type NotebookQuestionRef = { bank: NotebookBank; questionId: string };
export type Notebook = { id: string; name: string; isDefault: boolean; questions: NotebookQuestionRef[] };

export function sameNotebookQuestion(a: NotebookQuestionRef, b: NotebookQuestionRef) {
  return a.bank === b.bank && a.questionId === b.questionId;
}

export function notebookName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function validName(value: string) {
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

const keyOf = (userId: string) => ["question-notebooks", userId] as const;
const invalidPayload = () => new Error("Não foi possível carregar os cadernos da sua conta.");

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
    const keys = new Set<string>();
    const questions: NotebookQuestionRef[] = [];
    for (const ref of row.questions) {
      if (!ref || (ref.bank !== "public" && ref.bank !== "private") ||
          typeof ref.questionId !== "string" || !ref.questionId) throw invalidPayload();
      const key = ref.bank + ":" + ref.questionId;
      if (keys.has(key)) throw invalidPayload();
      keys.add(key);
      questions.push({ bank: ref.bank, questionId: ref.questionId });
    }
    result.push({ id: row.id, name: row.name, isDefault: row.isDefault, questions });
  }
  if (result.filter(row => row.isDefault).length !== 1) throw invalidPayload();
  return result;
}

// The SQL migration owns the RPC signatures. Generated Supabase types update with the backend.
type NotebookRpc = "notebook_list" | "notebook_create" | "notebook_rename" | "notebook_delete" | "notebook_set_question";

async function rpc(name: NotebookRpc, userId: string, args: Record<string, string | boolean> = {}, signal?: AbortSignal) {
  const request = supabase.rpc(name as never, { p_user_id: userId, ...args } as never);
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) {
    if (error.code === "23505") throw new Error("Já existe um caderno com esse nome.");
    if (error.code === "42501" || error.code === "23503") {
      throw new Error("Não foi possível acessar este caderno ou questão com sua conta.");
    }
    throw new Error("Não foi possível sincronizar seus cadernos. Verifique a conexão e tente de novo.");
  }
  return data as unknown;
}

export function useNotebooks(userId: string) {
  return useQuery({
    queryKey: keyOf(userId),
    queryFn: async ({ signal }) => parseNotebookPayload(await rpc("notebook_list", userId, {}, signal)),
    enabled: !!userId,
    staleTime: 30_000,
    gcTime: 60_000,
    refetchOnWindowFocus: "always",
    retry: false,
  });
}

export function useNotebookActions(userId: string) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: keyOf(userId), exact: true });
  return {
    create: async (value: string, question?: NotebookQuestionRef) => {
      const id = await rpc("notebook_create", userId, {
        p_name: validName(value),
        ...(question ? { p_bank: question.bank, p_question_id: question.questionId } : {}),
      });
      if (typeof id !== "string" || !id) throw invalidPayload();
      await refresh();
      return id;
    },
    rename: async (id: string, value: string) => {
      await rpc("notebook_rename", userId, { p_notebook_id: id, p_name: validName(value) });
      await refresh();
    },
    remove: async (id: string) => {
      await rpc("notebook_delete", userId, { p_notebook_id: id });
      await refresh();
    },
    saveQuestions: async (id: string, bank: NotebookBank, questionIds: readonly string[]) => {
      const { rows, onConflict } = notebookBatchRows(userId, id, bank, questionIds);
      if (!rows.length) return;
      // One insert for the whole selection; RLS checks each link. Existing links stay unchanged.
      const { error } = await supabase.from("question_notebook_items" as never)
        .upsert(rows as never, { onConflict, ignoreDuplicates: true });
      if (error) {
        if (error.code === "42501" || error.code === "23503") {
          throw new Error("O caderno ou uma das questões não está mais disponível. Confira a seleção e tente de novo.");
        }
        throw new Error("Não foi possível salvar a seleção. Tente novamente.");
      }
      await refresh();
    },
    setQuestion: async (id: string, ref: NotebookQuestionRef, saved: boolean) => {
      await rpc("notebook_set_question", userId, {
        p_notebook_id: id, p_bank: ref.bank, p_question_id: ref.questionId, p_saved: saved,
      });
      await refresh();
    },
  };
}
