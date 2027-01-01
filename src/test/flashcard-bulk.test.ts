import { describe, expect, it, vi } from "vitest";
import {
  applyBulkTagChange,
  changeSelectedIds,
  deleteBlankFlashcards,
  executeBulkFlashcards,
  filterFlashcardRows,
  hasFlashcardBlank,
  parseBulkTags,
  postgresTextArray,
  readBlankFlashcards,
  FLASHCARD_BLANK_SQL_REGEX,
} from "@/lib/flashcard-bulk";
import { PGlite } from "@electric-sql/pglite";
const uid = (n: number) => "10000000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const owner = uid(1),
  source = uid(2),
  other = uid(3);
const card = (i: number, tags: string[] = ["Antiga"]) => ({
  id: uid(i),
  tags,
  image_annotation: null,
  image_id: null,
  image_position: null,
});
const blank = (i: number, deck = source, front = "Resposta [...]", user = owner, pub = false) => ({
  id: uid(i),
  deck_id: deck,
  front,
  flashcard_decks: { name: "Curso::Baralho", user_id: user, is_public: pub },
});
describe("edição de flashcards em lote", () => {
  it("mantém campos não escolhidos, etiquetas e confirma apenas IDs gravados", async () => {
    const list = Array.from({ length: 161 }, (_, i) => card(i + 10));
    const current = new Map(list.map((x) => [x.id, x]));
    const write = vi.fn(
      async (_owner: string, _deck: string, ids: string[], _patch: unknown, _guard: unknown) => ids,
    );
    const read = vi.fn(async (_owner: string, _deck: string, ids: string[]) =>
      ids.map((id) => current.get(id)!),
    );
    const check = vi.fn(async () => {});
    const result = await executeBulkFlashcards(
      owner,
      source,
      list.map((x) => x.id),
      { kind: "edit", edit: { difficulty: "Difícil", tags: { mode: "add", values: ["Nova"] } } },
      { write, read, check },
    );
    expect(result.confirmed).toHaveLength(161);
    expect(result.remaining).toEqual([]);
    expect(write.mock.calls.map((c) => c[2].length)).toEqual([80, 80, 1]);
    for (const [a, b, _, patch, guard] of write.mock.calls) {
      expect([a, b]).toEqual([owner, source]);
      expect(patch).toEqual({ difficulty: "Difícil", tags: ["Antiga", "Nova"] });
      expect(guard).toEqual({ ordinary: false, tags: ["Antiga"] });
    }
  });
  it("interrompe em caso de resposta parcial e não executa cartões não confirmados", async () => {
    const list = Array.from({ length: 100 }, (_, i) => card(i + 10));
    const read = async (_owner: string, _deck: string, ids: string[]) =>
      ids.map((id) => list.find((c) => c.id === id)!);
    const write = vi.fn(async (_owner: string, _deck: string, ids: string[]) => ids.slice(0, -1));
    const result = await executeBulkFlashcards(
      owner,
      source,
      list.map((x) => x.id),
      { kind: "edit", edit: { classification: { area: "Pediatria", subject: "Vacinas" } } },
      { read, write, check: async () => {} },
    );
    expect(write).toHaveBeenCalledTimes(1);
    expect(result.confirmed).toHaveLength(79);
    expect(result.remaining).toHaveLength(21);
    expect(result.error).toBeTruthy();
  });
  it("recusa mover ou excluir máscaras/setas antes de qualquer gravação", async () => {
    const write = vi.fn(async () => []);
    const read = async () => [{ ...card(10), image_id: uid(100) }];
    for (const operation of [
      { kind: "delete" },
      { kind: "edit", edit: { deckId: other } },
    ] as const) {
      const result = await executeBulkFlashcards(owner, source, [uid(10)], operation, {
        write,
        read,
        check: async () => {},
      });
      expect(result.confirmed).toEqual([]);
      expect(result.error).toMatch(/máscaras/);
    }
    expect(write).not.toHaveBeenCalled();
  });
  it("deduplica etiquetas, escapa arrays PostgreSQL e filtra sem selecionar fora do resultado", () => {
    expect(parseBulkTags("Dose, dose, Vacinas\n ")).toEqual(["Dose", "Vacinas"]);
    expect(applyBulkTagChange(["Dose", "Antiga"], { mode: "remove", values: ["dose"] })).toEqual([
      "Antiga",
    ]);
    expect(postgresTextArray(['a"b', "c\\d", "e,f"])).toBe('{"a\\"b","c\\\\d","e,f"}');
    const base = { front: "P", back: "R", tags: [], difficulty: null, subject: "Vacinas" };
    const rows = [
      { ...base, id: "1", area: "Pediatria" },
      { ...base, id: "2", area: "Clínica" },
    ];
    const result = filterFlashcardRows(rows, {
      search: "p",
      area: "Pediatria",
      subject: "Vacinas",
      difficulty: "__none",
    });
    expect([
      ...changeSelectedIds(
        new Set(),
        result.map((c) => c.id),
        true,
      ),
    ]).toEqual(["1"]);
  });
});
describe("lacunas globais privadas", () => {
  const valid = ["[...]", "[... ]", "[ … ]", "texto <span>[...]</span>", "[ . . . ]"];
  const invalid = ["...", "texto…", "[A]", "[..]", "[exemplo]", "sem lacuna"];
  it("a mesma expressão funciona no navegador e no banco PostgreSQL", async () => {
    const db = new PGlite();
    try {
      for (const front of [...valid, ...invalid]) {
        const want = valid.includes(front);
        expect(hasFlashcardBlank(front)).toBe(want);
        const result = await db.query<{ matches: boolean }>(
          "select $1::text ~ $2::text as matches",
          [front, FLASHCARD_BLANK_SQL_REGEX],
        );
        expect(result.rows[0]?.matches).toBe(want);
      }
    } finally {
      await db.close();
    }
  });
  it("pagina todos os baralhos e não inclui conteúdo público, alheio ou sem marcador", async () => {
    const rows = Array.from({ length: 625 }, (_, i) => blank(i + 10, i % 2 ? source : other));
    rows.push(
      blank(999, source, "[...] ", uid(9)),
      blank(1000, source, "[...] ", owner, true),
      blank(1001, source, "[texto]"),
    );
    const page = vi.fn(async (_owner: string, after: string | undefined, limit: number) =>
      rows.filter((row) => !after || row.id > after).slice(0, limit),
    );
    const result = await readBlankFlashcards(
      owner,
      {},
      { page, check: async () => {}, reread: async () => [], remove: async () => [] },
    );
    expect(result).toHaveLength(625);
    expect(new Set(result.map((c) => c.deckId)).size).toBe(2);
    expect(page.mock.calls.map((c) => c[2])).toEqual([250, 250, 250]);
  });
  it("exclui somente os IDs revisados em lotes e não apaga cartão corrigido após busca", async () => {
    const rows = Array.from({ length: 85 }, (_, i) => blank(i + 10, i % 2 ? source : other));
    const selected = rows.map((r) => ({
      id: r.id,
      deckId: r.deck_id,
      deckName: "Curso",
      excerpt: "[...]",
    }));
    const reread = vi.fn(async (_owner: string, ids: string[]) =>
      ids.map((id) => {
        const r = rows.find((x) => x.id === id)!;
        return id === selected[40]!.id ? { ...r, front: "Corrigido" } : r;
      }),
    );
    const remove = vi.fn(async (_owner: string, cards: typeof selected) => cards.map((c) => c.id));
    const result = await deleteBlankFlashcards(
      owner,
      selected,
      {},
      { check: async () => {}, page: async () => [], reread, remove },
    );
    expect(result.confirmed).toHaveLength(40);
    expect(result.remaining).toHaveLength(45);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0]?.[1]).toEqual(selected.slice(0, 40));
    expect(result.error).toMatch(/mudaram/);
  });
});
