import { useEffect, useRef, useState, type ReactNode } from "react";
import { Highlighter as HlIcon, X } from "lucide-react";

/** Highlights are stored as "field:start:end" (field = "s" for statement or the option letter). Legacy entries are plain text. */
type Span = { start: number; end: number; key: string };
const parse = (h: string) => { const m = /^([^:]+):(\d+):(\d+)$/.exec(h); return m ? { field: m[1]!, start: +m[2]!, end: +m[3]! } : null; };

function spansFor(text: string, field: string, hl: string[], sourceOffset: number | undefined): Span[] {
  const out: Span[] = [];
  for (const h of hl) {
    const p = parse(h);
    if (p) {
      if (p.field !== field) continue;
      if (sourceOffset === undefined) {
        if (p.end <= text.length && p.start < p.end) out.push({ start: p.start, end: p.end, key: h });
      } else {
        const start = Math.max(0, p.start - sourceOffset);
        const end = Math.min(text.length, p.end - sourceOffset);
        if (start < end) out.push({ start, end, key: h });
      }
    }
    else if (h) { const i = text.indexOf(h); if (i >= 0) out.push({ start: i, end: i + h.length, key: h }); }
  }
  out.sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const s of out) { const last = merged[merged.length - 1]; if (last && s.start < last.end) continue; merged.push(s); }
  return merged;
}

/** Renders text with only the exact saved ranges marked. */
export function Marked({ text, hl, field, sourceOffset }: { text: string; hl: string[]; field: string; sourceOffset?: number }) {
  const spans = spansFor(text, field, hl, sourceOffset);
  const parts: ReactNode[] = [];
  let pos = 0;
  spans.forEach((s, i) => {
    if (s.start > pos) parts.push(text.slice(pos, s.start));
    parts.push(<mark key={i} data-hl={s.key} className="hl-mark">{text.slice(s.start, s.end)}</mark>);
    pos = s.end;
  });
  parts.push(text.slice(pos));
  return <span data-hl-field={field} data-hl-offset={sourceOffset}>{parts}</span>;
}

/** Character offset of (node, offset) inside container. */
function offsetIn(container: Node, node: Node, offset: number) {
  const r = document.createRange();
  r.selectNodeContents(container);
  r.setEnd(node, offset);
  return r.toString().length;
}

type Menu = { x: number; y: number; key: string; remove: boolean };

/** Shows a floating "Destacar" / "Remover destaque" menu for text selected inside children. */
export function HighlightZone({ hl, onChange, children }: { hl: string[]; onChange: (h: string[]) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.(".hl-menu")) setMenu(null); };
    const t = setTimeout(() => { document.addEventListener("mousedown", close); document.addEventListener("touchstart", close); }, 0);
    return () => { clearTimeout(t); document.removeEventListener("mousedown", close); document.removeEventListener("touchstart", close); };
  }, [menu]);

  // Touch: selection handles change the selection without touchend, so watch selectionchange too.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onSel = () => {
      if (!window.matchMedia?.("(pointer: coarse)").matches) return;
      clearTimeout(t);
      t = setTimeout(() => {
        const sel = window.getSelection();
        if (sel && sel.toString().trim().length >= 2 && ref.current?.contains(sel.anchorNode)) check(null);
      }, 350);
    };
    document.addEventListener("selectionchange", onSel);
    return () => { clearTimeout(t); document.removeEventListener("selectionchange", onSel); };
  });

  const onUp = (e: React.MouseEvent | React.TouchEvent) => {
    const target = e.target as HTMLElement;
    setTimeout(() => check(target), 10);
  };
  const check = (target: HTMLElement | null) => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && sel.toString().trim().length >= 2 && ref.current?.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      const el = (n: Node) => (n.nodeType === 1 ? (n as Element) : n.parentElement);
      const fs = el(range.startContainer)?.closest("[data-hl-field]");
      const fe = el(range.endContainer)?.closest("[data-hl-field]");
      if (fs && fs === fe) {
        const base = Number(fs.getAttribute("data-hl-offset") ?? 0);
        const start = base + offsetIn(fs, range.startContainer, range.startOffset);
        const end = base + offsetIn(fs, range.endContainer, range.endOffset);
        if (end > start) {
          const r = range.getBoundingClientRect();
          return setMenu({ x: r.left + r.width / 2, y: r.top, key: `${fs.getAttribute("data-hl-field")}:${start}:${end}`, remove: false });
        }
      }
    }
    const mark = target?.closest?.("mark[data-hl]");
    if (mark) {
      const r = mark.getBoundingClientRect();
      setMenu({ x: r.left + r.width / 2, y: r.top, key: mark.getAttribute("data-hl")!, remove: true });
    }
  };

  const apply = () => {
    if (!menu) return;
    onChange(menu.remove ? hl.filter((h) => h !== menu.key) : [...hl, menu.key]);
    window.getSelection()?.removeAllRanges();
    setMenu(null);
  };

  return (
    <div ref={ref} onMouseUp={onUp} onTouchEnd={onUp}>
      {children}
      {menu && (
        <button className="hl-menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.preventDefault()} onTouchStart={(e) => e.stopPropagation()} onClick={apply}>
          {menu.remove ? <><X className="h-3.5 w-3.5" /> Remover destaque</> : <><HlIcon className="h-3.5 w-3.5" /> Destacar</>}
        </button>
      )}
    </div>
  );
}

/** True when the user just dragged to select text (so a click shouldn't count as an answer). */
export const hasSelection = () => (window.getSelection()?.toString().trim().length ?? 0) > 0;
