import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Eraser, Highlighter, Trash2 } from "lucide-react";

const palette = [
  { color: "yellow", label: "Amarelo" },
  { color: "green", label: "Verde" },
  { color: "pink", label: "Rosa" },
  { color: "blue", label: "Azul" },
] as const;
type Color = (typeof palette)[number]["color"];
type Span = { start: number; end: number };
type Mark = Span & { color: Color };
const nameFor = (color: Color) => `summary-session-${color}`;

function getSelectionSpan(root: HTMLElement): Span | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer) || !range.toString().trim()) return null;
  const prefix = root.ownerDocument.createRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  return { start, end: start + range.toString().length };
}

/** Offsets are local to the rendered text. Never touch the HTML or the saved summary. */
function updateMarks(marks: Mark[], span: Span, color?: Color) {
  const next = marks.flatMap(mark => {
    if (span.end <= mark.start || span.start >= mark.end) return [mark];
    const remaining: Mark[] = [];
    if (mark.start < span.start) remaining.push({ ...mark, end: span.start });
    if (mark.end > span.end) remaining.push({ ...mark, start: span.end });
    return remaining;
  });
  if (color) next.push({ ...span, color });
  return next.sort((a, b) => a.start - b.start);
}

function renderMarks(root: HTMLElement, marks: Mark[]) {
  const owned = new Map<Color, Range[]>();
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let offset = 0, cursor = 0;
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

export function SummaryReadingHighlights({ reader, fullWidth, children }: {
  reader: RefObject<HTMLDivElement | null>;
  fullWidth: boolean;
  children: ReactNode;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(false);
  const [selected, setSelected] = useState<Span | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);

  useEffect(() => {
    const root = reader.current;
    if (!root || typeof Highlight !== "function" || !globalThis.CSS?.highlights) return;
    setAvailable(true);
    const doc = root.ownerDocument;
    function trackSelection() {
      if (!root) return;
      const span = getSelectionSpan(root);
      if (!span && doc.getSelection()?.isCollapsed && toolbar.current?.contains(doc.activeElement)) return;
      setSelected(old => old?.start === span?.start && old?.end === span?.end ? old : span);
    }
    doc.addEventListener("selectionchange", trackSelection);
    return () => doc.removeEventListener("selectionchange", trackSelection);
  }, [reader]);

  useEffect(() => {
    if (available && reader.current && marks.length) return renderMarks(reader.current, marks);
    return undefined;
  }, [available, marks, reader]);

  function apply(color?: Color) {
    const root = reader.current;
    const span = root && (getSelectionSpan(root) ?? selected);
    if (!span || !root) return;
    setMarks(old => updateMarks(old, span, color));
    setSelected(null);
    const selection = root.ownerDocument.getSelection();
    if (selection?.anchorNode && root.contains(selection.anchorNode)) selection.removeAllRanges();
  }

  const canErase = !!selected && marks.some(mark =>
    mark.start < selected.end && mark.end > selected.start);
  const button = "inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring aria-disabled:opacity-40";

  return (
    <div className={fullWidth ? "min-w-0" : "mx-auto min-w-0 max-w-3xl"}>
      {available && (
        <div className="sticky top-0 z-10 mb-4 rounded-lg border border-border bg-card p-1 text-card-foreground">
          <div ref={toolbar} role="group" aria-label="Grifos temporários"
            className="flex flex-wrap items-center gap-x-1"
            onPointerDown={event => {
              if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
            }}>
            <div className="flex min-w-0 flex-1 basis-36 items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
              <Highlighter size={16} aria-hidden="true" className="shrink-0" />
              <span>Selecione o texto e escolha uma cor. Os grifos somem ao fechar.</span>
            </div>
            <div className="flex max-w-full flex-wrap items-center">
              {palette.map(({ color, label }) => (
                <button type="button" key={color} className={button} title={label}
                  aria-label={`Grifar em ${label.toLowerCase()}`} aria-disabled={!selected}
                  onClick={() => { if (selected) apply(color); }}>
                  <span className="summary-session-swatch size-5 rounded-full border border-black/20" data-color={color} aria-hidden="true" />
                </button>
              ))}
              <button type="button" className={button} aria-label="Apagar grifo da seleção"
                title="Apagar grifo da seleção" aria-disabled={!canErase} onClick={() => { if (canErase) apply(); }}>
                <Eraser size={18} aria-hidden="true" />
              </button>
              <button type="button" className={button} aria-label="Limpar todos os grifos"
                title="Limpar todos os grifos" aria-disabled={!marks.length} onClick={() => { if (marks.length) setMarks([]); }}>
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
