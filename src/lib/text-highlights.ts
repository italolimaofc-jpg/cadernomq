export const highlightPalette = [
  { color: "yellow", label: "Amarelo" },
  { color: "green", label: "Verde" },
  { color: "pink", label: "Rosa" },
  { color: "blue", label: "Azul" },
] as const;

export const questionHighlightPalette = [
  highlightPalette[0],
  { color: "red", label: "Vermelho" },
  highlightPalette[3],
  highlightPalette[1],
] as const;

export type HighlightColor =
  | (typeof highlightPalette)[number]["color"]
  | (typeof questionHighlightPalette)[number]["color"];
export type TextSpan = { start: number; end: number };
export type TextHighlight = TextSpan & { color: HighlightColor };

export function intersects(a: TextSpan, b: TextSpan) {
  return a.start < b.end && b.start < a.end;
}

export function updateTextHighlights(
  marks: TextHighlight[],
  span: TextSpan,
  color?: HighlightColor,
) {
  const next = marks.flatMap((mark) => {
    if (!intersects(mark, span)) return [mark];
    const remaining: TextHighlight[] = [];
    if (mark.start < span.start) remaining.push({ ...mark, end: span.start });
    if (mark.end > span.end) remaining.push({ ...mark, start: span.end });
    return remaining;
  });
  if (color) next.push({ ...span, color });
  const merged: TextHighlight[] = [];
  for (const mark of next.sort((a, b) => a.start - b.start)) {
    const previous = merged.at(-1);
    if (previous?.end === mark.start && previous.color === mark.color) {
      previous.end = mark.end;
    } else {
      merged.push({ ...mark });
    }
  }
  return merged;
}

export function textOffset(container: Node, node: Node, offset: number) {
  const prefix = container.ownerDocument!.createRange();
  prefix.selectNodeContents(container);
  prefix.setEnd(node, offset);
  return prefix.toString().length;
}
