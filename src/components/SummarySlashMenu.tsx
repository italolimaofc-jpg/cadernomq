import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Editor } from "@tiptap/react";
import { summarySlashOptions, type SummarySlashId, type SummarySlashMatch } from "@/lib/summary-slash";
import { cn } from "@/lib/utils";

export function SummarySlashMenu({ editor, container, match, active, canShowOutline, menuId, onActivate, onPick }: {
  editor: Editor;
  container: RefObject<HTMLDivElement | null>;
  match: SummarySlashMatch;
  active: number;
  canShowOutline: boolean;
  menuId: string;
  onActivate: (index: number) => void;
  onPick: (command: SummarySlashId) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [place, setPlace] = useState({ top: 58, above: false, maxHeight: 280 });
  const commands = summarySlashOptions(match.query, canShowOutline);

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return undefined;
    function position() {
      if (editor.isDestroyed || !root) return;
      try {
        const caret = editor.view.coordsAtPos(match.to);
        const rect = root.getBoundingClientRect();
        let upper = 0;
        let lower = window.visualViewport?.height ?? window.innerHeight;
        for (let parent = root.parentElement; parent; parent = parent.parentElement) {
          if (/^(?:auto|scroll|hidden|clip)$/.test(getComputedStyle(parent).overflowY)) {
            const bounds = parent.getBoundingClientRect();
            upper = Math.max(upper, bounds.top);
            lower = Math.min(lower, bounds.bottom);
          }
        }
        const below = lower - caret.bottom - 10;
        const availableAbove = caret.top - upper - 10;
        const above = below < 250 && availableAbove > below;
        setPlace({
          top: (above ? caret.top - 6 : caret.bottom + 6) - rect.top,
          above,
          maxHeight: Math.max(58, Math.min(300, above ? availableAbove : below)),
        });
      } catch { /* layout APIs are optional in non-visual test engines */ }
    }
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [editor, container, match.to]);

  useEffect(() => {
    const element = list.current?.children[active];
    if (element instanceof HTMLElement && list.current) {
      const container = list.current;
      const y = element.offsetTop - container.offsetTop;
      if (y < container.scrollTop) container.scrollTop = y;
      else if (y + element.offsetHeight > container.scrollTop + container.clientHeight) {
        container.scrollTop = y + element.offsetHeight - container.clientHeight;
      }
    }
  }, [active, match.query]);

  useEffect(() => {
    const input = editor.view.dom;
    input.setAttribute("aria-controls", menuId);
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-activedescendant", `${menuId}-${active}`);
    return () => {
      input.removeAttribute("aria-controls");
      input.removeAttribute("aria-autocomplete");
      input.removeAttribute("aria-activedescendant");
    };
  }, [editor, menuId, active]);

  return (
    <div data-summary-slash-menu className={cn("absolute inset-x-2 z-40 max-w-sm rounded-lg border border-border bg-card shadow-xl", place.above && "-translate-y-full")}
      style={{ top: place.top }}>
      <ul ref={list} id={menuId} role="listbox" aria-label="Comandos do resumo" className="relative overflow-auto overscroll-contain p-1.5 text-sm" style={{ maxHeight: place.maxHeight }}>
        {commands.map((command, index) => (
          <li
            key={command.id} id={`${menuId}-${index}`} role="option" aria-selected={index === active}
            className={cn("min-h-11 cursor-pointer rounded-md px-2.5 py-2", index === active ? "bg-muted text-foreground" : "text-muted-foreground")}
            onMouseEnter={() => onActivate(index)}
            onMouseDown={event => event.preventDefault()}
            onClick={() => onPick(command.id)}
          >
            <span className="flex flex-wrap items-center gap-x-2">
              <span className="font-medium text-foreground">{command.label}</span>
              <kbd className="text-xs">/{command.id === "sumario" ? "sumário" : command.id}</kbd>
            </span>
            <span className="block text-xs">{command.hint}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
