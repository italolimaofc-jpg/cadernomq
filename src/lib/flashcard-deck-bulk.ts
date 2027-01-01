import { supabase } from "@/integrations/supabase/client";
import { ankiDeckLeafName } from "./anki-deck-name";
import type { MaterialLink } from "./study-material-link";

export type BulkDeck = {
  id: string;
  name: string;
  area: string;
  subject: string;
  description: string | null;
};
export type BulkDeckEdit = {
  classification?: MaterialLink;
  shortTitle?: boolean;
  description?: string | null;
};
export type BulkDeckOperation = { kind: "edit"; edit: BulkDeckEdit } | { kind: "delete" };
type Patch = Partial<Omit<BulkDeck, "id">>;
type Transport = {
  check(owner: string): Promise<void>;
  page(owner: string, after: string | undefined, signal?: AbortSignal): Promise<BulkDeck[]>;
  mutate(
    owner: string,
    ids: string[],
    patch: Patch | null,
    signal?: AbortSignal,
  ): Promise<string[]>;
};
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PAGE = 200;
const BATCH = 10;
async function checkSession(owner: string) {
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session?.user.id !== owner) throw Error("Sua sessão mudou. Reabra o editor.");
}
const transport: Transport = {
  check: checkSession,
  async page(owner, after, signal) {
    let q = supabase
      .from("flashcard_decks")
      .select("id,name,area,subject,description")
      .eq("user_id", owner)
      .eq("is_public", false)
      .order("id")
      .limit(PAGE);
    if (after) q = q.gt("id", after);
    const { data, error } = await (signal ? q.abortSignal(signal) : q);
    if (error || !data) throw Error("Não foi possível listar os baralhos privados.");
    return data;
  },
  async mutate(owner, ids, patch, signal) {
    const table = supabase.from("flashcard_decks");
    const q = (patch === null ? table.delete() : table.update(patch))
      .eq("user_id", owner)
      .eq("is_public", false)
      .in("id", ids)
      .select("id");
    const { data, error } = await (signal ? q.abortSignal(signal) : q);
    if (error || !data)
      throw Error("Alteração não confirmada. Atualize a lista antes de tentar novamente.");
    return data.map((row) => row.id);
  },
};
export async function readBulkDecks(owner: string, signal?: AbortSignal, api = transport) {
  if (!uuid.test(owner)) throw Error("Conta inválida.");
  await api.check(owner);
  const rows: BulkDeck[] = [];
  let after: string | undefined;
  for (;;) {
    signal?.throwIfAborted();
    const page = await api.page(owner, after, signal);
    for (const row of page) {
      if (!uuid.test(row.id) || (after && row.id <= after))
        throw Error("Lista de baralhos inconsistente.");
      rows.push(row);
      after = row.id;
    }
    if (page.length < PAGE) return rows;
  }
}
export function deckPatch(row: BulkDeck, edit: BulkDeckEdit): Patch {
  const patch: Patch = {};
  if (edit.classification) {
    const { area, subject } = edit.classification;
    if (!area.trim() || !subject.trim()) throw Error("Selecione uma classificação existente.");
    if (row.area !== area || row.subject !== subject) {
      patch.area = area;
      patch.subject = subject;
    }
  }
  if (edit.shortTitle) {
    const name = ankiDeckLeafName(row.name);
    if (name && name !== row.name) patch.name = name;
  }
  if (edit.description !== undefined && edit.description !== row.description)
    patch.description = edit.description;
  return patch;
}
export async function executeBulkDecks(
  owner: string,
  selected: readonly BulkDeck[],
  op: BulkDeckOperation,
  opts: { signal?: AbortSignal; stop?: () => boolean; progress?: (n: number) => void } = {},
  api = transport,
) {
  const ids = selected.map((row) => row.id);
  if (
    !uuid.test(owner) ||
    !ids.length ||
    ids.some((id) => !uuid.test(id)) ||
    new Set(ids).size !== ids.length
  )
    throw Error("Seleção inválida.");
  if (
    op.kind === "edit" &&
    !op.edit.classification &&
    !op.edit.shortTitle &&
    op.edit.description === undefined
  )
    throw Error("Escolha uma alteração.");
  const groups = new Map<string, { patch: Patch | null; ids: string[] }>();
  const confirmed = new Set<string>();
  for (const row of selected) {
    const patch = op.kind === "delete" ? null : deckPatch(row, op.edit);
    if (patch && !Object.keys(patch).length) {
      confirmed.add(row.id);
      continue;
    }
    const key = JSON.stringify(patch);
    const group = groups.get(key) ?? { patch, ids: [] };
    group.ids.push(row.id);
    groups.set(key, group);
  }
  let error: string | undefined;
  try {
    for (const group of groups.values()) {
      for (let i = 0; i < group.ids.length; i += BATCH) {
        opts.signal?.throwIfAborted();
        if (opts.stop?.()) throw Error("Operação interrompida.");
        await api.check(owner);
        const batch = group.ids.slice(i, i + BATCH);
        const result = await api.mutate(owner, batch, group.patch, opts.signal);
        const expected = new Set(batch);
        for (const id of result) if (expected.has(id)) confirmed.add(id);
        opts.progress?.(confirmed.size);
        if (
          result.length !== batch.length ||
          batch.some((id) => !confirmed.has(id)) ||
          result.some((id) => !expected.has(id))
        )
          throw Error("Alguns baralhos mudaram ou não estão mais disponíveis.");
      }
    }
  } catch (err) {
    error = err instanceof Error ? err.message : "Operação não confirmada.";
  }
  return {
    confirmed: ids.filter((id) => confirmed.has(id)),
    remaining: ids.filter((id) => !confirmed.has(id)),
    error,
  };
}
