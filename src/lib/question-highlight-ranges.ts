import {
  highlightPalette,
  updateTextHighlights,
  type HighlightColor,
  type TextHighlight,
  type TextSpan,
} from "./text-highlights";

export type QuestionSpan = TextSpan & { field: string };
export type HighlightField = { field: string; text: string; offset: number };
type QuestionMark = QuestionSpan & TextHighlight;

function position(value: string): QuestionMark | null {
  const match = /^([^:]+):(\d+):(\d+)(?::(yellow|green|pink|blue))?$/.exec(value);
  if (!match) return null;
  const [, field, start, end, color] = match;
  return {
    field: field!,
    start: Number(start),
    end: Number(end),
    color: highlightPalette.find((item) => item.color === color)?.color ?? "yellow",
  };
}

function legacy(value: string, field: HighlightField): QuestionMark | null {
  if (!value) return null;
  const index = field.text.indexOf(value);
  if (index < 0) return null;
  const start = field.offset + index;
  return { field: field.field, start, end: start + value.length, color: "yellow" };
}

export function questionMarksFor(values: string[], field: HighlightField, sliced: boolean) {
  let marks: TextHighlight[] = [];
  for (const value of values) {
    const mark = position(value) ?? legacy(value, field);
    if (!mark || mark.field !== field.field) continue;
    if (!sliced && mark.end > field.text.length) continue;
    const span = {
      start: Math.max(0, mark.start - field.offset),
      end: Math.min(field.text.length, mark.end - field.offset),
    };
    if (span.start < span.end) marks = updateTextHighlights(marks, span, mark.color);
  }
  return marks;
}

/** Resolve old literal selections against the same displayed fields used for rendering.
 * Keep any unresolved or untouched entry in its original format. */
export function editQuestionHighlights(
  values: string[],
  fields: HighlightField[],
  spans: QuestionSpan[],
  color?: HighlightColor,
) {
  const edits = new Map<string, TextSpan[]>();
  for (const span of spans) {
    const group = edits.get(span.field) ?? [];
    group.push(span);
    edits.set(span.field, group);
  }
  const next: string[] = [];
  const changed = new Map<string, TextHighlight[]>();
  const encode = (mark: QuestionMark) => `${mark.field}:${mark.start}:${mark.end}:${mark.color}`;

  for (const value of values) {
    const parsed = position(value);
    const matches = parsed ? [parsed] : fields.flatMap((field) => legacy(value, field) ?? []);
    if (!matches.some((mark) => edits.has(mark.field))) {
      next.push(value);
      continue;
    }
    for (const mark of matches) {
      if (!edits.has(mark.field)) {
        next.push(encode(mark));
      } else if (mark.start < mark.end) {
        changed.set(
          mark.field,
          updateTextHighlights(changed.get(mark.field) ?? [], mark, mark.color),
        );
      }
    }
  }
  for (const [field, selections] of edits) {
    let marks = changed.get(field) ?? [];
    for (const span of selections) marks = updateTextHighlights(marks, span, color);
    for (const mark of marks) next.push(encode({ ...mark, field }));
  }
  return next;
}
