import type { Deck, FlashcardOverview } from "./flashcards";

const PREPARED_ROOT = "Caderno organizado v1";
const technicalCollision = /^\[Caderno origem [^\[\]\r\n]+\]$/u;
const collator = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

/** Original import path, not the per-card classification or the mutable display title. */
export function ankiHierarchyPath(source: string): string[] {
  const segments = source
    .split("::")
    .map((s) => s.trim())
    .filter(Boolean);
  if (
    !segments.length ||
    segments.length > 64 ||
    new TextEncoder().encode(segments.join("")).length > 8192 ||
    segments.some((part) => /[\u0000-\u001f\u007f]/.test(part))
  )
    throw Error("O caminho do baralho Anki excede os limites de organização.");
  return segments;
}
/** The prepared archive is a transport envelope: only the original Anki folders are visible. */
export function visibleHierarchyPath(path: readonly string[]): string[] {
  let result = [...path];
  if (result[0] === PREPARED_ROOT && result.length >= 4) {
    result = result.slice(3);
    // A collision marker is technical only in this reserved envelope, immediately before the leaf.
    if (result.length >= 2 && technicalCollision.test(result[result.length - 2]!))
      result.splice(result.length - 2, 1);
  }
  return result.filter((part) => part.trim().length > 0);
}
export function deckHierarchyPath(deck: Pick<Deck, "name" | "hierarchy_path">) {
  if (deck.hierarchy_path?.length) return visibleHierarchyPath(deck.hierarchy_path);
  // Legacy imports kept the full path in the name. Recover the visual path without writing data.
  if (deck.name.includes("::"))
    return visibleHierarchyPath(
      deck.name
        .split("::")
        .map((s) => s.trim())
        .filter(Boolean),
    );
  return [deck.name.trim() || "Baralho"];
}
export type DeckCounters = {
  cards: number;
  due: number;
  mastered: number;
  difficultyTotal: number;
  difficultyCount: number;
};
export const emptyDeckCounters = (): DeckCounters => ({
  cards: 0,
  due: 0,
  mastered: 0,
  difficultyTotal: 0,
  difficultyCount: 0,
});
export function collectDeckCounters(cards: readonly FlashcardOverview[], now = Date.now()) {
  const counters = new Map<string, DeckCounters>();
  const score: Record<string, number> = { Fácil: 1, Média: 2, Difícil: 3 };
  for (const card of cards) {
    const stat = counters.get(card.deck_id) ?? emptyDeckCounters();
    stat.cards++;
    if (!card.next_due || Date.parse(card.next_due) <= now) stat.due++;
    if (card.mastery === "dominado") stat.mastered++;
    if (card.difficulty) {
      stat.difficultyCount++;
      stat.difficultyTotal += score[card.difficulty] ?? 2;
    }
    counters.set(card.deck_id, stat);
  }
  return counters;
}
export type DeckTreeNode = {
  key: string;
  label: string;
  path: string[];
  children: DeckTreeNode[];
  decks: Deck[];
  deckCount: number;
  counters: DeckCounters;
};
type BuildingNode = Omit<DeckTreeNode, "children"> & { children: Map<string, BuildingNode> };
function sumCounters(a: DeckCounters, b: DeckCounters) {
  return {
    cards: a.cards + b.cards,
    due: a.due + b.due,
    mastered: a.mastered + b.mastered,
    difficultyTotal: a.difficultyTotal + b.difficultyTotal,
    difficultyCount: a.difficultyCount + b.difficultyCount,
  };
}
function node(path: string[]): BuildingNode {
  return {
    key: JSON.stringify(path),
    label: path.at(-1) ?? "",
    path,
    children: new Map(),
    decks: [],
    deckCount: 0,
    counters: emptyDeckCounters(),
  };
}
/** One node per visual path; duplicate visual leaves keep distinct deck IDs and metadata. */
export function buildDeckTree(
  decks: readonly Deck[],
  counters: ReadonlyMap<string, DeckCounters>,
): DeckTreeNode[] {
  const root = node([]);
  const seen = new Set<string>();
  for (const deck of decks) {
    if (seen.has(deck.id)) continue;
    seen.add(deck.id);
    const path = deckHierarchyPath(deck);
    let current = root;
    const stat = counters.get(deck.id) ?? emptyDeckCounters();
    for (const part of path) {
      let child = current.children.get(part);
      if (!child) {
        child = node([...current.path, part]);
        current.children.set(part, child);
      }
      child.deckCount++;
      child.counters = sumCounters(child.counters, stat);
      current = child;
    }
    current.decks.push(deck);
  }
  const finish = (item: BuildingNode): DeckTreeNode => ({
    ...item,
    children: [...item.children.values()].map(finish),
  });
  // Input deck order is the selected sort order; insertion order respects the earliest
  // occurrence of each folder. Direct decks remain separate even on a shared leaf.
  return [...root.children.values()].map(finish);
}
export function treeFolderKeys(nodes: readonly DeckTreeNode[]): string[] {
  const out: string[] = [];
  for (const item of nodes)
    if (item.children.length || item.decks.length > 1) {
      out.push(item.key);
      out.push(...treeFolderKeys(item.children));
    }
  return out;
}
export function compareHierarchicalDeckNames(a: Deck, b: Deck) {
  return collator.compare(deckHierarchyPath(a).join(" › "), deckHierarchyPath(b).join(" › "));
}
export function searchHierarchy(deck: Deck, term: string) {
  const fold = (value: string) =>
    value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
  return fold([deck.name, ...deckHierarchyPath(deck), deck.area, deck.subject].join(" ")).includes(
    fold(term.trim()),
  );
}
