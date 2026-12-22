import { useEffect, useRef, useState, type RefObject, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Eraser, Highlighter, Trash2 } from "lucide-react";
import { highlightPalette, type HighlightColor } from "@/lib/text-highlights";

type Placement = { x: number; y: number; below: boolean; host: HTMLElement; width: number };

function placeToolbar(root: HTMLElement, range: Range, touch: boolean, preferredWidth: number): Placement | null {
  const view = root.ownerDocument.defaultView;
  if (!view) return null;
  const viewport = view.visualViewport;
  const viewportLeft = viewport?.offsetLeft ?? 0;
  const viewportTop = viewport?.offsetTop ?? 0;
  const viewportRight = viewportLeft + (viewport?.width ?? view.innerWidth);
  const viewportBottom = viewportTop + (viewport?.height ?? view.innerHeight);
  const dialog = root.closest<HTMLElement>('[role="dialog"]');
  const bounds = dialog?.getBoundingClientRect();
  const left = Math.max(viewportLeft, bounds?.left ?? viewportLeft);
  const right = Math.min(viewportRight, bounds?.right ?? viewportRight);
  const top = Math.max(viewportTop, bounds?.top ?? viewportTop);
  const bottom = Math.min(viewportBottom, bounds?.bottom ?? viewportBottom);
  let clipTop = top;
  let clipBottom = bottom;

  for (let el: HTMLElement | null = root; el && el !== dialog; el = el.parentElement) {
    if (!/^(auto|scroll|hidden|clip)$/.test(view.getComputedStyle(el).overflowY)) continue;
    const clip = el.getBoundingClientRect();
    clipTop = Math.max(clipTop, clip.top);
    clipBottom = Math.min(clipBottom, clip.bottom);
  }

  const lines = Array.from(range.getClientRects()).filter(
    (line) =>
      line.bottom > clipTop &&
      line.top < clipBottom &&
      line.left + line.width > left &&
      line.left < right,
  );
  const line = lines[0];
  const width = right - left;
  if (!line || width <= 0) return null;
  const last = lines[lines.length - 1] ?? line;
  const roomAbove = line.top - top;
  const roomBelow = bottom - last.bottom;
  // Android puts its native text actions above the selection and its handles below.
  const below = touch
    ? roomBelow >= 84 || roomBelow > roomAbove - 58
    : roomAbove < 70 && roomBelow > roomAbove;
  const margin = Math.min(preferredWidth / 2, width / 2);
  const x = Math.max(left + margin, Math.min(line.left + line.width / 2, right - margin));
  const edge = below ? Math.min(last.bottom, clipBottom) : Math.max(line.top, clipTop);
  const gap = touch ? (below ? 12 : -58) : 0;
  const toolbarSpace = view.matchMedia("(max-width: 767px), (pointer: coarse)").matches ? 68 : 48;
  const y = below
    ? Math.min(edge + gap, Math.max(top, bottom - toolbarSpace))
    : Math.max(edge + gap, Math.min(top + toolbarSpace, bottom));
  return {
    host: dialog ?? root.ownerDocument.body,
    below,
    width,
    x: x - (bounds?.left ?? 0) - (dialog?.clientLeft ?? 0),
    y: y - (bounds?.top ?? 0) - (dialog?.clientTop ?? 0),
  };
}

export function useHighlightSelection<T>(
  rootRef: RefObject<HTMLDivElement | null>,
  read: (root: HTMLElement, range: Range) => T | null,
  enabled: boolean,
  layoutKey?: unknown,
  preferredWidth = 296,
) {
  const toolbar = useRef<HTMLDivElement>(null);
  const interacting = useRef(false);
  const touchSelection = useRef(false);
  const [active, setActive] = useState<{
    value: T;
    placement: Placement;
    signature: string;
  } | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !enabled) return;
    const doc = root.ownerDocument;
    const view = doc.defaultView;
    const viewport = view?.visualViewport;

    function track() {
      if (!root || interacting.current) return;
      const selection = doc.getSelection();
      if (selection?.isCollapsed && toolbar.current?.contains(doc.activeElement)) return;
      const range =
        selection && !selection.isCollapsed && selection.rangeCount
          ? selection.getRangeAt(0)
          : null;
      if (!range || !root.contains(range.startContainer) || !root.contains(range.endContainer)) {
        setActive(null);
        return;
      }
      const value = read(root, range);
      const placement = value && placeToolbar(root, range, touchSelection.current, preferredWidth);
      if (!value || !placement) {
        setActive(null);
        return;
      }
      const signature = JSON.stringify([
        value,
        placement.x,
        placement.y,
        placement.below,
        placement.width,
      ]);
      setActive((current) =>
        current?.signature === signature && current.placement.host === placement.host
          ? current
          : { value, placement, signature },
      );
    }

    function onPointerDown(event: PointerEvent) {
      interacting.current = toolbar.current?.contains(event.target as Node) ?? false;
      if (!interacting.current) touchSelection.current = event.pointerType === "touch";
    }

    function onPointerEnd() {
      interacting.current = false;
    }

    track();
    doc.addEventListener("selectionchange", track);
    doc.addEventListener("pointerdown", onPointerDown, true);
    doc.addEventListener("pointerup", onPointerEnd, true);
    doc.addEventListener("pointercancel", onPointerEnd, true);
    doc.addEventListener("scroll", track, { capture: true, passive: true });
    view?.addEventListener("resize", track);
    viewport?.addEventListener("resize", track);
    viewport?.addEventListener("scroll", track);
    return () => {
      interacting.current = false;
      doc.removeEventListener("selectionchange", track);
      doc.removeEventListener("pointerdown", onPointerDown, true);
      doc.removeEventListener("pointerup", onPointerEnd, true);
      doc.removeEventListener("pointercancel", onPointerEnd, true);
      doc.removeEventListener("scroll", track, true);
      view?.removeEventListener("resize", track);
      viewport?.removeEventListener("resize", track);
      viewport?.removeEventListener("scroll", track);
    };
  }, [rootRef, read, enabled, layoutKey, preferredWidth]);

  function dismiss() {
    const root = rootRef.current;
    const selection = root?.ownerDocument.getSelection();
    if (selection?.anchorNode && root?.contains(selection.anchorNode)) selection.removeAllRanges();
    setActive(null);
  }

  return { active: enabled ? active : null, toolbar, dismiss };
}

export function HighlightToolbar({
  toolbar,
  placement,
  label,
  canErase,
  canClear,
  onApply,
  onErase,
  onClear,
  palette = highlightPalette,
  extraActions,
}: {
  toolbar: RefObject<HTMLDivElement | null>;
  placement: Placement;
  label: string;
  canErase: boolean;
  canClear: boolean;
  onApply: (color: HighlightColor) => void;
  onErase: () => void;
  onClear: () => void;
  palette?: ReadonlyArray<{ color: HighlightColor; label: string }> | undefined;
  extraActions?: ReactNode;
}) {
  const action =
    "highlight-action rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring";

  return createPortal(
    <div
      ref={toolbar}
      role="group"
      aria-label={label}
      className={extraActions ? "hl-menu hl-menu-summary-actions" : "hl-menu"}
      data-below={placement.below}
      style={{
        left: placement.x,
        top: placement.y,
        position: placement.host === placement.host.ownerDocument.body ? "fixed" : "absolute",
        maxWidth: Math.max(0, placement.width - 16),
      }}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse") event.preventDefault();
      }}
    >
      {palette.length > 0 && <Highlighter size={14} aria-hidden="true" className="shrink-0" />}
      {palette.map(({ color, label }) => (
        <button
          type="button"
          key={color}
          className={action}
          title={label}
          aria-label={`Grifar em ${label.toLowerCase()}`}
          onClick={() => onApply(color)}
        >
          <span
            className="highlight-swatch size-4 rounded-full border border-black/20"
            data-color={color}
            aria-hidden="true"
          />
        </button>
      ))}
      {extraActions}
      {canErase && (
        <button
          type="button"
          className={action}
          aria-label="Apagar grifo da seleção"
          title="Apagar grifo da seleção"
          onClick={onErase}
        >
          <Eraser size={16} aria-hidden="true" />
        </button>
      )}
      {canClear && (
        <button
          type="button"
          className={action}
          aria-label="Limpar todos os grifos"
          title="Limpar todos os grifos"
          onClick={onClear}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      )}
    </div>,
    placement.host,
  );
}

