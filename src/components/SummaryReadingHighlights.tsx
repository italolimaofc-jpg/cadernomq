import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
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
type Selection = Span & { x: number; y: number; below: boolean; dialog: HTMLElement | null };
const nameFor = (color: Color) => `summary-session-${color}`;

function getSelectedText(root: HTMLElement): Selection | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer) || !range.toString().trim()) return null;
  const closestButton = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest("button");
  if (closestButton(range.startContainer) || closestButton(range.endContainer)) return null;
  const prefix = root.ownerDocument.createRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  // Work in dialog coordinates when the preview is transformed, and keep the menu
  // outside its scrolling pane so it cannot be clipped by overflow.
  const view = root.ownerDocument.defaultView;
  const dialog = root.closest<HTMLElement>('[role="dialog"]');
  const bounds = dialog?.getBoundingClientRect();
  const left = bounds?.left ?? 0;
  const right = bounds?.right ?? view?.innerWidth ?? 0;
  const top = bounds?.top ?? 0;
  let clipTop = Math.max(0, top);
  let clipBottom = Math.min(bounds?.bottom ?? Infinity, view?.innerHeight ?? 0);
  for (let el = root.parentElement; el && el !== dialog; el = el.parentElement) {
    if (!/^(auto|scroll|hidden|clip)$/.test(view?.getComputedStyle(el).overflowY ?? "")) continue;
    const clip = el.getBoundingClientRect();
    clipTop = Math.max(clipTop, clip.top);
    clipBottom = Math.min(clipBottom, clip.bottom);
  }
  const rect = Array.from(range.getClientRects()).find(line => line.bottom > clipTop && line.top < clipBottom);
  if (!rect) return null;
  const below = rect.top - top < 70;
  const margin = Math.min(148, (right - left) / 2);
  const x = Math.max(left + margin, Math.min(rect.left + rect.width / 2, right - margin));
  return {
    start, end: start + range.toString().length, below, dialog,
    x: x - left - (dialog?.clientLeft ?? 0),
    y: (below ? rect.bottom : Math.max(rect.top, clipTop)) - top - (dialog?.clientTop ?? 0),
  };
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
  const [selected, setSelected] = useState<Selection | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);

  useEffect(() => {
    const root = reader.current;
    if (!root || typeof Highlight !== "function" || !globalThis.CSS?.highlights) return;
    setAvailable(true);
    const doc = root.ownerDocument;
    function trackSelection() {
      if (!root) return;
      const span = getSelectedText(root);
      if (!span && doc.getSelection()?.isCollapsed && toolbar.current?.contains(doc.activeElement)) return;
      setSelected(old =>
        old?.start === span?.start && old?.end === span?.end &&
        old?.x === span?.x && old?.y === span?.y && old?.below === span?.below && old?.dialog === span?.dialog ? old : span);
    }
    const view = doc.defaultView;
    trackSelection();
    doc.addEventListener("selectionchange", trackSelection);
    doc.addEventListener("scroll", trackSelection, { capture: true, passive: true });
    view?.addEventListener("resize", trackSelection);
    return () => {
      doc.removeEventListener("selectionchange", trackSelection);
      doc.removeEventListener("scroll", trackSelection, true);
      view?.removeEventListener("resize", trackSelection);
    };
  }, [reader, fullWidth]);

  useEffect(() => {
    if (available && reader.current && marks.length) return renderMarks(reader.current, marks);
    return undefined;
  }, [available, marks, reader]);

  function dismiss() {
    const root = reader.current;
    const selection = root?.ownerDocument.getSelection();
    if (selection?.anchorNode && root?.contains(selection.anchorNode)) selection.removeAllRanges();
    setSelected(null);
  }

  function apply(color?: Color) {
    if (!selected) return;
    setMarks(old => updateMarks(old, selected, color));
    dismiss();
  }

  const canErase = !!selected && marks.some(mark =>
    mark.start < selected.end && mark.end > selected.start);
  const action = "summary-highlight-action rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring";

  const menu = available && selected ? (
    <div ref={toolbar} role="group" aria-label="Grifos temporários"
      className="hl-menu summary-highlight-menu" data-below={selected.below}
      style={{ left: selected.x, top: selected.y, position: selected.dialog ? "absolute" : "fixed" }}
      onMouseDown={event => event.preventDefault()}>
      <Highlighter size={14} aria-hidden="true" className="shrink-0" />
      {palette.map(({ color, label }) => (
        <button type="button" key={color} className={action} title={label}
          aria-label={`Grifar em ${label.toLowerCase()}`} onClick={() => apply(color)}>
          <span className="summary-session-swatch size-4 rounded-full border border-black/20" data-color={color} aria-hidden="true" />
        </button>
      ))}
      {canErase && <button type="button" className={action} aria-label="Apagar grifo da seleção"
        title="Apagar grifo da seleção" onClick={() => apply()}>
        <Eraser size={16} aria-hidden="true" />
      </button>}
      {marks.length > 0 && <button type="button" className={action}
        aria-label="Limpar todos os grifos" title="Limpar todos os grifos"
        onClick={() => { setMarks([]); dismiss(); }}>
        <Trash2 size={16} aria-hidden="true" />
      </button>}
    </div>
  ) : null;

  return (
    <div className={fullWidth ? "min-w-0" : "mx-auto min-w-0 max-w-3xl"}
      onKeyDownCapture={event => {
        if (event.key === "Escape" && selected) {
          event.stopPropagation();
          dismiss();
        }
      }}>
      {children}
      {available && !selected && marks.length > 0 && (
        <button type="button" className="summary-highlight-clear mt-2"
          onClick={() => { setMarks([]); dismiss(); }}>
          <Trash2 size={14} aria-hidden="true" /> Limpar todos os grifos
        </button>
      )}
      {menu && selected?.dialog ? createPortal(menu, selected.dialog) : menu}
    </div>
  );
}
