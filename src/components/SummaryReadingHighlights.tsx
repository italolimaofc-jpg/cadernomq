import { useCallback, useEffect, useState, type ReactNode, type RefObject } from "react";
import { Layers, MessageSquare, Trash2 } from "lucide-react";
import {
  intersects,
  textOffset,
  updateTextHighlights,
  type HighlightColor,
  type TextHighlight,
} from "@/lib/text-highlights";
import { anchorFromRange, type SummaryCommentAnchor } from "@/lib/summary-comment-anchor";
import { HighlightToolbar, useHighlightSelection } from "./HighlightToolbar";

const nameFor = (color: HighlightColor) => `summary-session-${color}`;

function readSelection(root: HTMLElement, range: Range) {
  const text = range.toString();
  if (!text.trim()) return null;
  const closestButton = (node: Node) =>
    (node instanceof Element ? node : node.parentElement)?.closest("button");
  if (closestButton(range.startContainer) || closestButton(range.endContainer)) return null;
  const start = textOffset(root, range.startContainer, range.startOffset);
  return { start, end: start + text.length };
}

function renderMarks(root: HTMLElement, marks: TextHighlight[]) {
  const owned = new Map<HighlightColor, Range[]>();
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let offset = 0,
    cursor = 0;
  for (let node = walker.nextNode(); node && cursor < marks.length; node = walker.nextNode()) {
    const limit = offset + (node as Text).length;
    if (!node.parentElement?.closest("button")) {
      for (let i = cursor; i < marks.length; i++) {
        const mark = marks[i];
        if (!mark || mark.start >= limit) break;
        if (mark.end <= offset) continue;
        const range = root.ownerDocument.createRange();
        range.setStart(node, Math.max(0, mark.start - offset));
        range.setEnd(node, Math.min(limit, mark.end) - offset);
        const ranges = owned.get(mark.color) ?? [];
        ranges.push(range);
        owned.set(mark.color, ranges);
      }
    }
    while ((marks[cursor]?.end ?? Infinity) <= limit) cursor++;
    offset = limit;
  }
  const registry = CSS.highlights;
  for (const [color, ranges] of owned) {
    const name = nameFor(color);
    const group = registry.get(name) ?? new Highlight();
    for (const range of ranges) group.add(range);
    registry.set(name, group);
  }
  return () => {
    for (const [color, ranges] of owned) {
      const name = nameFor(color);
      const group = registry.get(name);
      if (!group) continue;
      for (const range of ranges) group.delete(range);
      if (!group.size) registry.delete(name);
    }
  };
}

export function SummaryReadingHighlights({
  reader,
  fullWidth,
  children,
  onComment,
  onFlashcard,
}: {
  reader: RefObject<HTMLDivElement | null>;
  fullWidth: boolean;
  children: ReactNode;
  onComment?: ((anchor: SummaryCommentAnchor) => void) | undefined;
  onFlashcard?: ((quote: string) => void) | undefined;
}) {
  const [available, setAvailable] = useState(false);
  const [marks, setMarks] = useState<TextHighlight[]>([]);
  const hasActions = !!onComment || !!onFlashcard;
  const read = useCallback((root: HTMLElement, range: Range) => {
    const span = readSelection(root, range);
    if (!span) return null;
    return { ...span, anchor: hasActions ? anchorFromRange(root, range) : null };
  }, [hasActions]);
  const { active, toolbar, dismiss } = useHighlightSelection(
    reader, read, available || hasActions, fullWidth, hasActions ? 490 : 296,
  );

  useEffect(() => {
    setAvailable(typeof Highlight === "function" && !!globalThis.CSS?.highlights);
  }, []);

  useEffect(() => {
    if (available && reader.current && marks.length) return renderMarks(reader.current, marks);
    return undefined;
  }, [available, marks, reader]);

  function apply(color?: HighlightColor) {
    if (!active) return;
    setMarks((old) => updateTextHighlights(old, active.value, color));
    dismiss();
  }

  function clear() {
    setMarks([]);
    dismiss();
  }

  return (
    <div
      className={fullWidth ? "min-w-0" : "mx-auto min-w-0 max-w-3xl"}
      onKeyDownCapture={(event) => {
        if (event.key === "Escape" && active) {
          event.stopPropagation();
          dismiss();
        }
      }}
    >
      {children}
      {active && (
        <HighlightToolbar
          toolbar={toolbar}
          placement={active.placement}
          label="Grifos temporários"
          palette={available ? undefined : []}
          extraActions={hasActions && active.value.anchor ? <>
            {onComment && <button type="button" className="summary-selection-action" onClick={() => { if (active.value.anchor) onComment(active.value.anchor); dismiss(); }}><MessageSquare size={16} aria-hidden="true" /> Comentar</button>}
            {onFlashcard && <button type="button" className="summary-selection-action" onClick={() => { if (active.value.anchor) onFlashcard(active.value.anchor.quote); dismiss(); }}><Layers size={16} aria-hidden="true" /> Flashcard</button>}
          </> : undefined}
          canErase={marks.some((mark) => intersects(mark, active.value))}
          canClear={marks.length > 0}
          onApply={apply}
          onErase={() => apply()}
          onClear={clear}
        />
      )}
      {available && !active && marks.length > 0 && (
        <button type="button" className="highlight-clear mt-2" onClick={clear}>
          <Trash2 size={14} aria-hidden="true" /> Limpar todos os grifos
        </button>
      )}
    </div>
  );
}

