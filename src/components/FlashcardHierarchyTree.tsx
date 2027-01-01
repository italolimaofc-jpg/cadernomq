import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Folder, FolderOpen, Layers3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StudyIconEditButton } from "@/components/StudyIconPicker";
import type { StudyIconId } from "@/lib/study-icons";
import type { Deck } from "@/lib/flashcards";
import {
  buildDeckTree,
  treeFolderKeys,
  type DeckCounters,
  type DeckTreeNode,
} from "@/lib/flashcard-deck-hierarchy";

const PAGE = 120;
const fmt = (n: number) => n.toLocaleString("pt-BR");
type Row =
  | { kind: "folder"; node: DeckTreeNode; depth: number }
  | { kind: "deck"; deck: Deck; depth: number };
function isFolder(node: DeckTreeNode) {
  return node.children.length > 0 || node.decks.length > 1;
}
function flatten(
  nodes: readonly DeckTreeNode[],
  expanded: ReadonlySet<string>,
  depth = 0,
  rows: Row[] = [],
) {
  for (const node of nodes) {
    if (isFolder(node)) {
      rows.push({ kind: "folder", node, depth });
      if (expanded.has(node.key)) {
        for (const deck of node.decks) rows.push({ kind: "deck", deck, depth: depth + 1 });
        flatten(node.children, expanded, depth + 1, rows);
      }
    } else for (const deck of node.decks) rows.push({ kind: "deck", deck, depth });
  }
  return rows;
}
export function hierarchyIndent(depth: number) {
  return { "--deck-depth": Math.min(6, depth) } as CSSProperties;
}
export function FlashcardHierarchyTree({
  decks,
  counters,
  haveStats,
  filterKey,
  renderDeckRow,
  ownerKey,
  resolveFolderIcon,
  onEditFolderIcon,
}: {
  decks: Deck[];
  counters: ReadonlyMap<string, DeckCounters>;
  haveStats: boolean;
  filterKey: string;
  ownerKey: string;
  resolveFolderIcon?: (path: readonly string[]) => StudyIconId;
  onEditFolderIcon?: (path: readonly string[], trigger: HTMLButtonElement) => void;
  renderDeckRow: (deck: Deck, depth: number) => ReactNode;
}) {
  const tree = useMemo(() => buildDeckTree(decks, counters), [decks, counters]);
  const folderKeys = useMemo(() => treeFolderKeys(tree), [tree]);
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(filterKey ? folderKeys : tree.filter(isFolder).map((n) => n.key)),
  );
  const [limit, setLimit] = useState(PAGE);
  // Matching paths are expanded when a new filter is applied; afterwards every
  // folder remains individually collapsible. Card count updates don't reset navigation.
  useEffect(() => {
    if (filterKey) setExpanded(new Set(folderKeys));
    else {
      try {
        const saved = JSON.parse(
          sessionStorage.getItem("caderno:flashcard-folders:" + ownerKey) ?? "null",
        );
        if (Array.isArray(saved) && saved.every((key) => typeof key === "string")) {
          setExpanded(new Set(saved));
          setLimit(PAGE);
          return;
        }
      } catch {}
      setExpanded(new Set(tree.filter(isFolder).map((n) => n.key)));
    }
    setLimit(PAGE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, ownerKey]);
  const visible = useMemo(() => flatten(tree, expanded), [tree, expanded]);
  const openCount = folderKeys.filter((key) => expanded.has(key)).length;
  function save(next: Set<string>) {
    if (!filterKey && ownerKey)
      try {
        sessionStorage.setItem("caderno:flashcard-folders:" + ownerKey, JSON.stringify([...next]));
      } catch {}
    return next;
  }
  const toggle = (key: string) =>
    setExpanded((old) => {
      const next = new Set(old);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return save(next);
    });
  return (
    <section className="flashcard-tree" aria-label="Pastas e baralhos">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2 text-sm">
          <Layers3 className="size-5 text-primary-text" aria-hidden="true" />
          <p>
            <strong>{fmt(decks.length)} baralhos</strong>
            <span className="text-muted-foreground"> · {fmt(folderKeys.length)} pastas</span>
          </p>
        </div>
        {!!folderKeys.length && (
          <div className="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={openCount === folderKeys.length}
              onClick={() => {
                setExpanded(save(new Set(folderKeys)));
                setLimit(PAGE);
              }}
            >
              Expandir tudo
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!openCount}
              onClick={() => {
                setExpanded(save(new Set()));
                setLimit(PAGE);
              }}
            >
              Recolher tudo
            </Button>
          </div>
        )}
      </header>
      <ul className="space-y-1" aria-label="Hierarquia de baralhos">
        {visible.slice(0, limit).map((row) => {
          if (row.kind === "deck") return renderDeckRow(row.deck, row.depth);
          const { node, depth } = row,
            open = expanded.has(node.key);
          return (
            <li
              key={"folder:" + node.key}
              className="deck-hierarchy-indent relative"
              style={hierarchyIndent(depth)}
            >
              <button
                type="button"
                className="deck-hierarchy-folder"
                aria-expanded={open}
                aria-label={(open ? "Recolher pasta " : "Expandir pasta ") + node.label}
                title={node.path.join(" › ")}
                onClick={() => toggle(node.key)}
              >
                <span className="deck-hierarchy-chevron">
                  {open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                </span>
                <span className="deck-hierarchy-folder-icon" aria-hidden="true">
                  {!resolveFolderIcon &&
                    (open ? <FolderOpen aria-hidden="true" /> : <Folder aria-hidden="true" />)}
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate font-semibold text-foreground">{node.label}</span>
                  <span className="deck-hierarchy-meta">
                    {fmt(node.deckCount)} {node.deckCount === 1 ? "baralho" : "baralhos"}
                    {haveStats && ` · ${fmt(node.counters.cards)} cartões`}
                  </span>
                </span>
                {haveStats && (
                  <span className="deck-hierarchy-stats">
                    {node.counters.due > 0 && (
                      <span className="deck-hierarchy-due">
                        {fmt(node.counters.due)} para revisar
                      </span>
                    )}
                    <span className="deck-hierarchy-mastery" title="Cartões dominados">
                      {fmt(node.counters.mastered)}/{fmt(node.counters.cards)} dominados
                    </span>
                  </span>
                )}
              </button>
              {resolveFolderIcon && onEditFolderIcon && (
                <StudyIconEditButton
                  icon={resolveFolderIcon(node.path)}
                  label={`Alterar ícone da pasta ${node.label}`}
                  className="deck-hierarchy-folder-edit"
                  badgeClassName="deck-hierarchy-folder-icon"
                  onEdit={(trigger) => onEditFolderIcon(node.path, trigger)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {visible.length > limit && (
        <Button
          type="button"
          variant="outline"
          className="mt-3 w-full"
          onClick={() => setLimit((old) => old + PAGE)}
        >
          Mostrar mais · {fmt(limit)} de {fmt(visible.length)} itens
        </Button>
      )}
    </section>
  );
}
