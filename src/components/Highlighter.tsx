import { useEffect, useRef, useState, type ReactNode } from "react";
import { Highlighter as HlIcon, X } from "lucide-react";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Wraps every saved highlighted phrase inside `text` with <mark data-hl>. */
export function Marked({ text, hl }: { text: string; hl: string[] }) {
  const list = hl.filter(Boolean).sort((a, b) => b.length - a.length);
  if (!list.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${list.map(esc).join("|")})`, "g"));
  return <>{parts.map((p, i) => (list.includes(p) ? <mark key={i} data-hl={p} className="hl-mark">{p}</mark> : p))}</>;
}

type Menu = { x: number; y: number; text: string; remove: boolean };

/** Shows a floating "Destacar" / "Remover destaque" menu for text selected inside children. */
export function HighlightZone({ hl, onChange, children }: { hl: string[]; onChange: (h: string[]) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.(".hl-menu")) setMenu(null); };
    const t = setTimeout(() => document.addEventListener("mousedown", close), 0);
    return () => { clearTimeout(t); document.removeEventListener("mousedown", close); };
  }, [menu]);

  const onUp = (e: React.MouseEvent) => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? "";
    if (text.length >= 2 && sel && ref.current?.contains(sel.anchorNode)) {
      const r = sel.getRangeAt(0).getBoundingClientRect();
      return setMenu({ x: r.left + r.width / 2, y: r.top, text, remove: hl.includes(text) });
    }
    const mark = (e.target as HTMLElement).closest?.("mark[data-hl]");
    if (mark) {
      const r = mark.getBoundingClientRect();
      setMenu({ x: r.left + r.width / 2, y: r.top, text: mark.getAttribute("data-hl")!, remove: true });
    }
  };

  const apply = () => {
    if (!menu) return;
    onChange(menu.remove ? hl.filter((h) => h !== menu.text) : [...hl, menu.text]);
    window.getSelection()?.removeAllRanges();
    setMenu(null);
  };

  return (
    <div ref={ref} onMouseUp={onUp}>
      {children}
      {menu && (
        <button className="hl-menu" style={{ left: menu.x, top: menu.y }} onClick={apply}>
          {menu.remove ? <><X className="h-3.5 w-3.5" /> Remover destaque</> : <><HlIcon className="h-3.5 w-3.5" /> Destacar</>}
        </button>
      )}
    </div>
  );
}

/** True when the user just dragged to select text (so a click shouldn't count as an answer). */
export const hasSelection = () => (window.getSelection()?.toString().trim().length ?? 0) > 0;
