import { useRef, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import {
  editQuestionHighlights,
  questionMarksFor,
  type HighlightField,
  type QuestionSpan,
} from "@/lib/question-highlight-ranges";
import { intersects, questionHighlightPalette, textOffset, type HighlightColor } from "@/lib/text-highlights";
import { HighlightToolbar, useHighlightSelection } from "./HighlightToolbar";

export function Marked({
  text,
  hl,
  field,
  sourceOffset,
  leadingMarkerGap = false,
}: {
  text: string;
  hl: string[];
  field: string;
  sourceOffset?: number;
  leadingMarkerGap?: boolean;
}) {
  const marks = questionMarksFor(
    hl,
    { text, field, offset: sourceOffset ?? 0 },
    sourceOffset !== undefined,
  );
  // Visual-only spacing for old markers such as "-Taxa". The owning
  // highlight field remains a single span with the original textContent.
  const renderText = (start: number, end: number) => {
    if (leadingMarkerGap && start === 0 && end > 0) {
      return <span key="leading-marker"><span className="mr-1">{text[0]}</span>{text.slice(1, end)}</span>;
    }
    return text.slice(start, end);
  };
  const parts: ReactNode[] = [];
  let position = 0;
  for (const mark of marks) {
    if (mark.start > position) parts.push(renderText(position, mark.start));
    parts.push(
      <mark key={mark.start} className="hl-mark" data-color={mark.color}>
        {renderText(mark.start, mark.end)}
      </mark>,
    );
    position = mark.end;
  }
  parts.push(renderText(position, text.length));
  return (
    <span data-hl-field={field} data-hl-offset={sourceOffset}>
      {parts}
    </span>
  );
}

function readField(node: HTMLElement): HighlightField {
  return {
    field: node.dataset["hlField"]!,
    text: node.textContent ?? "",
    offset: Number(node.dataset["hlOffset"] ?? 0),
  };
}

function readSelection(root: HTMLElement, range: Range): QuestionSpan[] | null {
  const parts: QuestionSpan[] = [];
  for (const node of root.querySelectorAll<HTMLElement>("[data-hl-field]")) {
    if (!range.intersectsNode(node)) continue;
    const { field, text, offset } = readField(node);
    const start = node.contains(range.startContainer)
      ? textOffset(node, range.startContainer, range.startOffset)
      : 0;
    const end = node.contains(range.endContainer)
      ? textOffset(node, range.endContainer, range.endOffset)
      : text.length;
    if (start < end && text.slice(start, end).trim()) {
      parts.push({ field, start: offset + start, end: offset + end });
    }
  }
  return parts.length ? parts : null;
}

export function HighlightZone({
  hl,
  onChange,
  children,
}: {
  hl: string[];
  onChange: ((h: string[]) => void) | undefined;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const pointerStart = useRef<{ x: number; y: number; time: number; text: boolean } | null>(null);
  const suppressClick = useRef(false);
  const { active, toolbar, dismiss } = useHighlightSelection(root, readSelection, !!onChange);

  function apply(color?: HighlightColor) {
    if (!active || !root.current || !onChange) return;
    const fields = Array.from(
      root.current.querySelectorAll<HTMLElement>("[data-hl-field]"),
      readField,
    );
    dismiss();
    onChange(editQuestionHighlights(hl, fields, active.value, color));
  }

  function clear() {
    dismiss();
    onChange?.([]);
  }

  const canErase =
    !!active &&
    !!root.current &&
    Array.from(root.current.querySelectorAll<HTMLElement>("[data-hl-field]")).some((node) => {
      const field = readField(node);
      const selections = active.value.filter((span) => span.field === field.field);
      if (!selections.length) return false;
      return questionMarksFor(hl, field, node.hasAttribute("data-hl-offset")).some((mark) =>
        selections.some((span) =>
          intersects(span, { start: field.offset + mark.start, end: field.offset + mark.end }),
        ),
      );
    });

  return (
    <div
      ref={root}
      className="question-highlight-zone"
      onPointerDownCapture={(event) => {
        if (toolbar.current?.contains(event.target as Node)) return;
        suppressClick.current = false;
        pointerStart.current = {
          x: event.clientX,
          y: event.clientY,
          time: event.timeStamp,
          text: event.target instanceof Element && !!event.target.closest("[data-hl-field]"),
        };
      }}
      onPointerUpCapture={(event) => {
        if (toolbar.current?.contains(event.target as Node)) return;
        const start = pointerStart.current;
        pointerStart.current = null;
        suppressClick.current ||=
          hasSelection() ||
          (!!start &&
            (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6 ||
              (start.text &&
                event.pointerType !== "mouse" &&
                event.timeStamp - start.time >= 450)));
      }}
      onContextMenuCapture={(event) => {
        if (event.target instanceof Element && event.target.closest("[data-hl-field]"))
          suppressClick.current = true;
      }}
      onClickCapture={(event) => {
        if (
          event.detail > 0 &&
          suppressClick.current &&
          !toolbar.current?.contains(event.target as Node)
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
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
          label="Grifos da questão"
          palette={questionHighlightPalette}
          canErase={canErase}
          canClear={hl.length > 0}
          onApply={apply}
          onErase={() => apply()}
          onClear={clear}
        />
      )}
      {!active && onChange && hl.length > 0 && (
        <button type="button" className="highlight-clear mt-2" onClick={clear}>
          <Trash2 size={14} aria-hidden="true" /> Limpar todos os grifos
        </button>
      )}
    </div>
  );
}

export const hasSelection = () => !!window.getSelection()?.toString().trim();
