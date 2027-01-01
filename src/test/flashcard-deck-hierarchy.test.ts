import { describe, expect, it } from "vitest";
import {
  ankiHierarchyPath,
  visibleHierarchyPath,
  buildDeckTree,
  collectDeckCounters,
  searchHierarchy,
  deckHierarchyPath,
} from "@/lib/flashcard-deck-hierarchy";
import type { Deck, FlashcardOverview } from "@/lib/flashcards";
const deck = (id: string, name: string, path?: string[]): Deck => ({
  id,
  name,
  description: null,
  area: "Pediatria",
  subject: "Asma",
  created_at: "2027-01-01",
  ...(path ? { hierarchy_path: path } : {}),
});
const card = (
  id: string,
  deck_id: string,
  due: string | null,
  mastery: FlashcardOverview["mastery"] = "novo",
): FlashcardOverview => ({
  id,
  deck_id,
  area: "Pediatria",
  difficulty: null,
  next_due: due,
  mastery,
  created_at: "2027-01-01",
});
describe("hierarquia pessoal", () => {
  it("preserva caminho integral, oculta só o envelope e marcador técnico reservado", () => {
    const source =
      "Caderno organizado v1::Pediatria::Asma::Coleção::Respiratório::[Caderno origem 123]::Asma";
    const path = ankiHierarchyPath(source);
    expect(path.join("::")).toBe(source);
    expect(visibleHierarchyPath(path)).toEqual(["Coleção", "Respiratório", "Asma"]);
    expect(visibleHierarchyPath(["Coleção", "[Caderno origem 123]", "Asma"])).toEqual([
      "Coleção",
      "[Caderno origem 123]",
      "Asma",
    ]);
    expect(
      visibleHierarchyPath([
        "Caderno organizado v1",
        "Pediatria",
        "Asma",
        "[Caderno origem 123]",
        "A",
        "B",
      ]),
    ).toEqual(["[Caderno origem 123]", "A", "B"]);
  });
  it("mantém IDs distintos quando grupos de taxonomia compartilham exatamente o mesmo caminho visual", () => {
    const a = deck(
      "a",
      "Asma",
      ankiHierarchyPath("Caderno organizado v1::Pediatria::Asma::Coleção::Asma"),
    );
    const b = {
      ...deck(
        "b",
        "Asma",
        ankiHierarchyPath(
          "Caderno organizado v1::Pneumologia::Geral::Coleção::[Caderno origem 42]::Asma",
        ),
      ),
      area: "Pneumologia",
      subject: "Geral",
    };
    const parent = deck("p", "Coleção", ["Coleção"]);
    const counters = collectDeckCounters(
      [card("1", "a", null), card("2", "b", "2099-01-01", "dominado"), card("3", "p", null)],
      Date.parse("2027-01-01"),
    );
    const tree = buildDeckTree([a, b, parent], counters);
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({
      label: "Coleção",
      deckCount: 3,
      counters: { cards: 3, due: 2, mastered: 1 },
    });
    expect(tree[0]!.decks.map((d) => d.id)).toEqual(["p"]);
    expect(tree[0]!.children[0]!.decks.map((d) => [d.id, d.area, d.subject])).toEqual([
      ["a", "Pediatria", "Asma"],
      ["b", "Pneumologia", "Geral"],
    ]);
    const renamed: Deck = { ...a, name: "Nome alterado", area: "Cardiologia" };
    expect(deckHierarchyPath(renamed)).toEqual([
      "Coleção",
      "Asma",
    ]);
  });
  it("busca nomes, pastas e vínculos sem acentos e recupera legado sem alteração", () => {
    const d = deck("legado", "Avicena::Clínica::ASMA");
    expect(deckHierarchyPath(d)).toEqual(["Avicena", "Clínica", "ASMA"]);
    expect(searchHierarchy(d, "clinica")).toBe(true);
    expect(searchHierarchy(d, "pediatria")).toBe(true);
    expect(searchHierarchy(d, "ginecologia")).toBe(false);
    expect(deckHierarchyPath(deck("manual", "Meu baralho"))).toEqual(["Meu baralho"]);
  });
});
