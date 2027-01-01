import type { Deck } from "./flashcards";
import { deckHierarchyPath } from "./flashcard-deck-hierarchy";
import {
  defaultStudyIcon,
  type StudyFolderIconTarget,
  type StudyIconId,
  type StudyIconTarget,
} from "./study-icons";

type Lookup = (target: StudyIconTarget) => StudyIconId | undefined;
const pathKey = (path: readonly string[]) => JSON.stringify(path);
export const folderIconTarget = (path: readonly string[]): StudyFolderIconTarget => ({
  folderPath: path,
  title: path.at(-1) ?? "Pasta",
});
export const deckIconTarget = (deck: Pick<Deck, "id" | "name">) => ({
  deckId: deck.id,
  title: deck.name,
});

/** Resolve against the full account's decks, not the filtered/visible branch.
 * A folder preference wins over the mother deck as a source of inheritance.
 * A real, uniquely identified mother deck can also supply its existing explicit icon.
 * Duplicate visual paths never infer inheritance from arbitrary sibling decks. */
export function buildHierarchyIconResolver(decks: readonly Deck[], explicit: Lookup) {
  const paths = new Map<string, string[]>();
  const direct = new Map<string, Deck[]>();
  for (const deck of decks) {
    const path = deckHierarchyPath(deck),
      key = pathKey(path);
    paths.set(deck.id, path);
    const group = direct.get(key) ?? [];
    group.push(deck);
    direct.set(key, group);
  }
  const mother = (path: readonly string[]) => {
    const candidates = direct.get(pathKey(path));
    return candidates?.length === 1 ? explicit(deckIconTarget(candidates[0]!)) : undefined;
  };
  const ownFolder = (path: readonly string[]) => explicit(folderIconTarget(path));
  function ancestor(path: readonly string[]) {
    for (let depth = path.length; depth > 0; depth--) {
      const ancestorPath = path.slice(0, depth);
      const icon = ownFolder(ancestorPath) ?? mother(ancestorPath);
      if (icon) return icon;
    }
    return undefined;
  }
  const fallbackFolder = (path: readonly string[]) => mother(path) ?? ancestor(path.slice(0, -1));
  const fallbackDeck = (deck: Deck) => {
    const path = paths.get(deck.id) ?? deckHierarchyPath(deck);
    // Grouped equal leaves/actual mother rows listen to an explicit folder choice at their
    // own path. A sibling's explicit card-deck icon is never inherited at the same depth.
    return ownFolder(path) ?? ancestor(path.slice(0, -1));
  };
  const resolveFolder = (path: readonly string[]) =>
    ownFolder(path) ?? fallbackFolder(path) ?? defaultStudyIcon(folderIconTarget(path));
  const resolveDeck = (deck: Deck) =>
    explicit(deckIconTarget(deck)) ?? fallbackDeck(deck) ?? defaultStudyIcon(deckIconTarget(deck));
  return { fallbackFolder, fallbackDeck, resolveFolder, resolveDeck };
}
