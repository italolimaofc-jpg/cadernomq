import { supabase } from "@/integrations/supabase/client";
import type { Flashcard } from "./flashcards";

export const BULK_FLASHCARD_PAGE_SIZE = 80;
export const BULK_DIFFICULTIES = ["Fácil", "Média", "Difícil"] as const;
type Difficulty = (typeof BULK_DIFFICULTIES)[number];
export type BulkTagChange = { mode: "add" | "remove" | "replace"; values: string[] };
export type BulkFlashcardEdit = {
  classification?: { area: string; subject: string };
  difficulty?: Difficulty | null;
  tags?: BulkTagChange;
  deckId?: string;
};
export type BulkFlashcardOperation = { kind: "edit"; edit: BulkFlashcardEdit } | { kind: "delete" };
export type BulkFlashcardResult = { confirmed: string[]; remaining: string[]; error?: string };
export type BulkTarget = { id: string; name: string };
type Patch = Partial<Pick<Flashcard, "area" | "subject" | "tags" | "difficulty" | "deck_id">>;
type BulkIdentity = Pick<Flashcard, "id" | "image_annotation" | "image_id" | "image_position">;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isOrdinaryBulkCard = (card: BulkIdentity) =>
  !card.image_annotation && !card.image_id && card.image_position == null;
export const normalizedTag = (tag: string) =>
  tag.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
export function parseBulkTags(raw: string) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const word of raw.split(/[,\n]/)) {
    const tag = word.trim().normalize("NFC");
    if (!tag || seen.has(normalizedTag(tag))) continue;
    if (tag.length > 80 || /[\u0000-\u001f\u007f]/.test(tag))
      throw Error("Cada etiqueta deve ter até 80 caracteres.");
    seen.add(normalizedTag(tag));
    result.push(tag);
  }
  if (result.length > 50) throw Error("Informe no máximo 50 etiquetas por operação.");
  return result;
}
export function applyBulkTagChange(current: string[], change: BulkTagChange) {
  const keys = new Set(change.values.map(normalizedTag));
  if (change.mode === "replace") return [...change.values];
  if (change.mode === "remove") return current.filter((tag) => !keys.has(normalizedTag(tag)));
  const existing = new Set(current.map(normalizedTag));
  return [...current, ...change.values.filter((tag) => !existing.has(normalizedTag(tag)))];
}
/** PostgREST eq on a PostgreSQL text[]: always quote and escape its elements. */
export function postgresTextArray(items: string[]) {
  return (
    "{" +
    items.map((item) => '"' + item.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"').join(",") +
    "}"
  );
}
export type FlashcardCardFilters = {
  search: string;
  area: string;
  subject: string;
  difficulty: string;
};
export const EMPTY_FLASHCARD_FILTERS: FlashcardCardFilters = {
  search: "",
  area: "",
  subject: "",
  difficulty: "",
};
export function filterFlashcardRows<
  T extends Pick<Flashcard, "front" | "back" | "tags" | "area" | "subject" | "difficulty">,
>(cards: readonly T[], filters: FlashcardCardFilters) {
  const term = filters.search.trim().toLocaleLowerCase("pt-BR");
  return cards.filter(
    (card) =>
      (!term ||
        [card.front, card.back, ...card.tags]
          .join(" ")
          .toLocaleLowerCase("pt-BR")
          .includes(term)) &&
      (!filters.area || card.area === filters.area) &&
      (!filters.subject || card.subject === filters.subject) &&
      (!filters.difficulty ||
        (filters.difficulty === "__none"
          ? card.difficulty == null
          : card.difficulty === filters.difficulty)),
  );
}
export function changeSelectedIds(
  current: ReadonlySet<string>,
  ids: readonly string[],
  selected: boolean,
) {
  const next = new Set(current);
  for (const id of ids) {
    if (selected) next.add(id);
    else next.delete(id);
  }
  return next;
}

type CurrentCard = BulkIdentity & { tags: string[] };
type BulkTransport = {
  check(
    owner: string,
    source: string,
    target: string | undefined,
    signal?: AbortSignal,
  ): Promise<void>;
  read(owner: string, source: string, ids: string[], signal?: AbortSignal): Promise<CurrentCard[]>;
  write(
    owner: string,
    source: string,
    ids: string[],
    patch: Patch | null,
    guard: { ordinary: boolean; tags?: string[] },
    signal?: AbortSignal,
  ): Promise<string[]>;
};
function validateOperation(
  owner: string,
  source: string,
  ids: string[],
  operation: BulkFlashcardOperation,
) {
  if (!uuid.test(owner) || !uuid.test(source) || !ids.length || ids.some((id) => !uuid.test(id)))
    throw Error("Seleção inválida. Reabra o baralho.");
  if (operation.kind === "delete") return;
  const { edit } = operation;
  const hasChange =
    edit.classification || edit.difficulty !== undefined || edit.tags || edit.deckId;
  if (!hasChange) throw Error("Escolha pelo menos uma alteração.");
  if (
    edit.classification &&
    (!edit.classification.area.trim() || !edit.classification.subject.trim())
  )
    throw Error("Selecione uma área e um assunto válidos.");
  if (
    edit.difficulty !== undefined &&
    edit.difficulty !== null &&
    !BULK_DIFFICULTIES.includes(edit.difficulty)
  )
    throw Error("Dificuldade inválida.");
  if (edit.deckId && (!uuid.test(edit.deckId) || edit.deckId === source))
    throw Error("Baralho de destino inválido.");
  if (edit.tags) {
    const normalized = parseBulkTags(edit.tags.values.join("\n"));
    if (
      normalized.length !== edit.tags.values.length ||
      normalized.some((tag, i) => tag !== edit.tags!.values[i])
    )
      throw Error("Etiquetas inválidas ou repetidas.");
    if (!normalized.length && edit.tags.mode !== "replace") throw Error("Informe as etiquetas.");
  }
}
function assertExactRows<T extends { id: string }>(expected: string[], rows: T[]) {
  const found = new Set(rows.map((row) => row.id));
  if (
    found.size !== expected.length ||
    rows.length !== found.size ||
    expected.some((id) => !found.has(id))
  )
    throw Error(
      "A seleção mudou ou contém cartões indisponíveis. Atualize a lista antes de continuar.",
    );
}
const cancelled = (signal?: AbortSignal) => signal?.throwIfAborted();

/** Snapshot only exact selected IDs; never a wildcard update. Each bounded write is acknowledged
 * by the IDs returned by the server. On timeout/conflict stop, preserving confirmed progress.
 * Add/remove tags uses a compare-and-swap guard so intervening edits cannot be overwritten. */
export async function executeBulkFlashcards(
  owner: string,
  source: string,
  selected: readonly string[],
  operation: BulkFlashcardOperation,
  transport: BulkTransport = supabaseBulkTransport,
  opts: { signal?: AbortSignal; onProgress?: (confirmed: number, total: number) => void } = {},
): Promise<BulkFlashcardResult> {
  const ids = [...new Set(selected)];
  validateOperation(owner, source, ids, operation);
  const ordinary = operation.kind === "delete" || !!operation.edit.deckId;
  const edit = operation.kind === "edit" ? operation.edit : undefined;
  const target = edit?.deckId;
  const confirmed = new Set<string>();
  try {
    cancelled(opts.signal);
    await transport.check(owner, source, target, opts.signal);
    // Preflight every selected row before any write, including ordinary-card eligibility.
    // Read only IDs and classification-independent metadata; never load question/media bodies.
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += BULK_FLASHCARD_PAGE_SIZE) {
      cancelled(opts.signal);
      const chunk = ids.slice(i, i + BULK_FLASHCARD_PAGE_SIZE);
      const rows = await transport.read(owner, source, chunk, opts.signal);
      assertExactRows(chunk, rows);
      if (ordinary && rows.some((row) => !isOrdinaryBulkCard(row)))
        throw Error("Cartões de máscaras/setas não podem ser movidos ou excluídos em lote.");
      chunks.push(chunk);
    }
    const base: Patch = {
      ...(edit?.classification ?? {}),
      ...(edit?.difficulty !== undefined ? { difficulty: edit.difficulty } : {}),
      ...(target ? { deck_id: target } : {}),
      ...(edit?.tags?.mode === "replace" ? { tags: edit.tags.values } : {}),
    };
    for (const chunk of chunks) {
      cancelled(opts.signal);
      await transport.check(owner, source, target, opts.signal);
      // If tags are being added or removed, reread fresh tags immediately before the write.
      const change = edit?.tags;
      const grouped = new Map<string, { ids: string[]; patch: Patch | null; tags?: string[] }>();
      if (change && change.mode !== "replace") {
        const rows = await transport.read(owner, source, chunk, opts.signal);
        assertExactRows(chunk, rows);
        for (const row of rows) {
          if (ordinary && !isOrdinaryBulkCard(row))
            throw Error("A seleção mudou durante a edição.");
          const key = JSON.stringify(row.tags);
          const group = grouped.get(key) ?? {
            ids: [],
            patch: { ...base, tags: applyBulkTagChange(row.tags, change) },
            tags: row.tags,
          };
          group.ids.push(row.id);
          grouped.set(key, group);
        }
      } else grouped.set("", { ids: chunk, patch: operation.kind === "delete" ? null : base });
      for (const group of grouped.values()) {
        cancelled(opts.signal);
        const written = await transport.write(
          owner,
          source,
          group.ids,
          group.patch,
          { ordinary, ...(group.tags ? { tags: group.tags } : {}) },
          opts.signal,
        );
        const expected = new Set(group.ids);
        for (const id of written) if (expected.has(id)) confirmed.add(id);
        opts.onProgress?.(confirmed.size, ids.length);
        if (
          written.length !== group.ids.length ||
          new Set(written).size !== written.length ||
          written.some((id) => !expected.has(id))
        )
          throw Error(
            "Nem todos os cartões foram confirmados; a seleção pode ter mudado em outro dispositivo.",
          );
      }
    }
    return { confirmed: [...confirmed], remaining: [] };
  } catch (error) {
    return {
      confirmed: [...confirmed],
      remaining: ids.filter((id) => !confirmed.has(id)),
      error: opts.signal?.aborted
        ? "Operação interrompida."
        : error instanceof Error
          ? error.message
          : "Não foi possível confirmar a operação.",
    };
  }
}

async function checkSession(owner: string) {
  const { data, error } = await supabase.auth.getSession();
  if (error || data.session?.user.id !== owner) throw Error("A conta mudou. Entre novamente.");
}
const supabaseBulkTransport: BulkTransport = {
  async check(owner, source, target, signal) {
    await checkSession(owner);
    cancelled(signal);
    let query = supabase
      .from("flashcard_decks")
      .select("id")
      .eq("id", source)
      .eq("user_id", owner)
      .eq("is_public", false);
    const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
    if (error || !data) throw Error("O baralho privado não está disponível.");
    if (target) {
      query = supabase
        .from("flashcard_decks")
        .select("id")
        .eq("id", target)
        .eq("user_id", owner)
        .eq("is_public", false)
        .is("image_source", null);
      const destination = await (signal ? query.abortSignal(signal) : query).maybeSingle();
      if (destination.error || !destination.data)
        throw Error("O baralho de destino não está disponível.");
    }
  },
  async read(owner, source, ids, signal) {
    const query = supabase
      .from("flashcards")
      .select("id,tags,image_annotation,image_id,image_position")
      .eq("user_id", owner)
      .eq("deck_id", source)
      .in("id", ids);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error || !data) throw Error("Não foi possível conferir todos os cartões selecionados.");
    return data as CurrentCard[];
  },
  async write(owner, source, ids, patch, guard, signal) {
    await checkSession(owner);
    cancelled(signal);
    let query = (
      patch === null
        ? supabase.from("flashcards").delete()
        : supabase.from("flashcards").update(patch)
    )
      .eq("user_id", owner)
      .eq("deck_id", source)
      .in("id", ids);
    if (guard.ordinary)
      query = query.is("image_annotation", null).is("image_id", null).is("image_position", null);
    if (guard.tags) query = query.filter("tags", "eq", postgresTextArray(guard.tags));
    const selected = query.select("id");
    const { data, error } = await (signal ? selected.abortSignal(signal) : selected);
    if (error || !data)
      throw Error("A gravação não foi confirmada. Atualize os dados antes de tentar novamente.");
    return data.map(({ id }) => id);
  },
};
export async function readBulkTargets(owner: string, source: string, signal?: AbortSignal) {
  await checkSession(owner);
  const targets: BulkTarget[] = [];
  let last: string | undefined;
  for (;;) {
    cancelled(signal);
    let query = supabase
      .from("flashcard_decks")
      .select("id,name")
      .eq("user_id", owner)
      .eq("is_public", false)
      .is("image_source", null)
      .neq("id", source)
      .order("id")
      .limit(200);
    if (last) query = query.gt("id", last);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error || !data) throw Error("Não foi possível carregar os baralhos de destino.");
    if (last && data[0] && data[0].id <= last) throw Error("Página de baralhos inválida.");
    targets.push(...data);
    if (data.length < 200) return targets.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    last = data.at(-1)?.id;
    if (!last) throw Error("Página de baralhos inválida.");
  }
}

// Match only an actual omission marker, never arbitrary brackets or a plain ellipsis in prose.
export const FLASHCARD_BLANK_REGEX = /\[\s*(?:(?:\.\s*){3,}|(?:…\s*)+)\]/u;
export const FLASHCARD_BLANK_SQL_REGEX =
  "\\[[[:space:]]*((\\.[[:space:]]*){3,}|(…[[:space:]]*)+)\\]";
export function hasFlashcardBlank(front: string) {
  return FLASHCARD_BLANK_REGEX.test(front);
}
export type BlankFlashcard = { id: string; deckId: string; deckName: string; excerpt: string };
type BlankRow = {
  id: string;
  deck_id: string;
  front: string;
  flashcard_decks: { name: string; user_id: string; is_public: boolean } | null;
};
function blankExcerpt(front: string) {
  const m = FLASHCARD_BLANK_REGEX.exec(front);
  const start = Math.max(0, (m?.index ?? 0) - 140);
  return (
    (start ? "…" : "") + front.slice(start, start + 320) + (front.length > start + 320 ? "…" : "")
  );
}
const BLANK_READ_FIELDS = "id,deck_id,front,flashcard_decks!inner(name,user_id,is_public)";
const BLANK_SCAN_PAGE = 250;
const BLANK_DELETE_PAGE = 40;
type BlankTransport = {
  check(owner: string): Promise<void>;
  page(
    owner: string,
    after: string | undefined,
    limit: number,
    signal?: AbortSignal,
  ): Promise<BlankRow[]>;
  reread(owner: string, ids: string[], signal?: AbortSignal): Promise<BlankRow[]>;
  remove(owner: string, rows: BlankFlashcard[], signal?: AbortSignal): Promise<string[]>;
};
const blankTransport: BlankTransport = {
  check: checkSession,
  async page(owner, after, limit, signal) {
    let query = supabase
      .from("flashcards")
      .select(BLANK_READ_FIELDS)
      .eq("user_id", owner)
      .eq("flashcard_decks.user_id", owner)
      .eq("flashcard_decks.is_public", false)
      .is("image_annotation", null)
      .is("image_id", null)
      .is("image_position", null)
      .filter("front", "match", FLASHCARD_BLANK_SQL_REGEX)
      .order("id")
      .limit(limit);
    if (after) query = query.gt("id", after);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error || !data)
      throw Error("Não foi possível localizar os cartões com lacunas. Tente novamente.");
    return data as unknown as BlankRow[];
  },
  async reread(owner, ids, signal) {
    const query = supabase
      .from("flashcards")
      .select(BLANK_READ_FIELDS)
      .eq("user_id", owner)
      .eq("flashcard_decks.user_id", owner)
      .eq("flashcard_decks.is_public", false)
      .is("image_annotation", null)
      .is("image_id", null)
      .is("image_position", null)
      .filter("front", "match", FLASHCARD_BLANK_SQL_REGEX)
      .in("id", ids);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error || !data) throw Error("Não foi possível conferir os cartões selecionados.");
    return data as unknown as BlankRow[];
  },
  async remove(owner, rows, signal) {
    await checkSession(owner);
    cancelled(signal);
    // Explicit deck-ID/card-ID pairs, no wildcard delete. The marker predicate is checked
    // again in the actual mutation, so correcting a card after the preview makes it ineligible.
    const groups = new Map<string, string[]>();
    for (const row of rows) {
      const set = groups.get(row.deckId) ?? [];
      set.push(row.id);
      groups.set(row.deckId, set);
    }
    const pairs = [...groups]
      .map(([deck, ids]) => `and(deck_id.eq.${deck},id.in.(${ids.join(",")}))`)
      .join(",");
    const query = supabase
      .from("flashcards")
      .delete()
      .eq("user_id", owner)
      .in(
        "id",
        rows.map((row) => row.id),
      )
      .or(pairs)
      .is("image_annotation", null)
      .is("image_id", null)
      .is("image_position", null)
      .filter("front", "match", FLASHCARD_BLANK_SQL_REGEX)
      .select("id");
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error || !data)
      throw Error("Exclusão não confirmada. Atualize a lista antes de tentar novamente.");
    return data.map((row) => row.id);
  },
};
function eligibleBlank(row: BlankRow, owner: string) {
  return (
    uuid.test(row.id) &&
    uuid.test(row.deck_id) &&
    row.flashcard_decks?.user_id === owner &&
    row.flashcard_decks.is_public === false &&
    hasFlashcardBlank(row.front)
  );
}
/** Query only private, own ordinary cards with the omission marker; store a small preview per ID. */
export async function readBlankFlashcards(
  owner: string,
  opts: { signal?: AbortSignal; onProgress?: (count: number) => void } = {},
  transport: BlankTransport = blankTransport,
) {
  if (!uuid.test(owner)) throw Error("Conta inválida.");
  await transport.check(owner);
  const result: BlankFlashcard[] = [];
  let last: string | undefined;
  for (;;) {
    cancelled(opts.signal);
    const rows = await transport.page(owner, last, BLANK_SCAN_PAGE, opts.signal);
    if (rows.length > BLANK_SCAN_PAGE) throw Error("Página inválida.");
    for (const row of rows) {
      if (!uuid.test(row.id) || (last && row.id <= last)) throw Error("Página fora de ordem.");
      last = row.id;
      if (eligibleBlank(row, owner))
        result.push({
          id: row.id,
          deckId: row.deck_id,
          deckName: row.flashcard_decks!.name,
          excerpt: blankExcerpt(row.front),
        });
    }
    opts.onProgress?.(result.length);
    if (rows.length < BLANK_SCAN_PAGE) return result;
  }
}
/** Cross-deck destructive operation, still bounded and exact, not a bank-wide DELETE.
 * Recheck each row before writing; show partial progress if state changes. */
export async function deleteBlankFlashcards(
  owner: string,
  selected: readonly BlankFlashcard[],
  opts: {
    signal?: AbortSignal;
    onProgress?: (confirmed: number, total: number) => void;
    shouldStop?: () => boolean;
  } = {},
  transport: BlankTransport = blankTransport,
): Promise<BulkFlashcardResult> {
  const byId = new Map(selected.map((card) => [card.id, card]));
  const ids = [...byId.keys()];
  if (
    !uuid.test(owner) ||
    !ids.length ||
    [...byId.values()].some((row) => !uuid.test(row.id) || !uuid.test(row.deckId))
  )
    throw Error("Seleção inválida.");
  const confirmed = new Set<string>();
  try {
    for (let at = 0; at < ids.length; at += BLANK_DELETE_PAGE) {
      if (opts.shouldStop?.()) throw Error("Operação interrompida entre lotes.");
      cancelled(opts.signal);
      await transport.check(owner);
      const chunk = ids.slice(at, at + BLANK_DELETE_PAGE);
      const rows = await transport.reread(owner, chunk, opts.signal);
      assertExactRows(chunk, rows);
      if (
        rows.some((row) => !eligibleBlank(row, owner) || row.deck_id !== byId.get(row.id)!.deckId)
      )
        throw Error("Alguns cartões mudaram de baralho ou já não têm lacuna. Atualize a lista.");
      const written = await transport.remove(
        owner,
        chunk.map((id) => byId.get(id)!),
        opts.signal,
      );
      const expected = new Set(chunk);
      for (const id of written) if (expected.has(id)) confirmed.add(id);
      opts.onProgress?.(confirmed.size, ids.length);
      if (
        written.length !== chunk.length ||
        new Set(written).size !== written.length ||
        written.some((id) => !expected.has(id))
      )
        throw Error("Nem todas as exclusões foram confirmadas.");
    }
    return { confirmed: [...confirmed], remaining: [] };
  } catch (err) {
    return {
      confirmed: [...confirmed],
      remaining: ids.filter((id) => !confirmed.has(id)),
      error: opts.signal?.aborted
        ? "Operação interrompida."
        : err instanceof Error
          ? err.message
          : "Não foi possível confirmar a exclusão.",
    };
  }
}
