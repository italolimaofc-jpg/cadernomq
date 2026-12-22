/** UTF-16 offsets in the reader's text nodes (excluding interactive image controls). */
export type SummaryCommentAnchor = {
  quote: string;
  prefix: string;
  suffix: string;
  start_offset: number;
};
export const MAX_COMMENT_QUOTE = 2000;
export const MAX_COMMENT_BODY = 4000;
const CONTEXT = 64;

function nodes(root: Node): Text[] {
  const doc = root.ownerDocument;
  if (!doc) return [];
  const walker = doc.createTreeWalker(root, 4);
  const result: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.parentElement?.closest("button,[aria-hidden='true']")) result.push(n as Text);
  }
  return result;
}
export function summaryAnchorText(root: Node) {
  return nodes(root)
    .map((n) => n.data)
    .join("");
}
export function makeSummaryAnchor(
  text: string,
  start: number,
  end: number,
): SummaryCommentAnchor | null {
  if (start < 0 || end > text.length || end <= start) return null;
  const quote = text.slice(start, end);
  if (!quote.trim() || quote.length > MAX_COMMENT_QUOTE) return null;
  return {
    quote,
    start_offset: start,
    prefix: text.slice(Math.max(0, start - CONTEXT), start).replace(/^[\uDC00-\uDFFF]/, ""),
    suffix: text.slice(end, end + CONTEXT).replace(/[\uD800-\uDBFF]$/, ""),
  };
}
export function anchorFromRange(root: HTMLElement, range: Range): SummaryCommentAnchor | null {
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const before = root.ownerDocument.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const start = summaryAnchorText(before.cloneContents()).length;
  const quote = summaryAnchorText(range.cloneContents());
  return makeSummaryAnchor(summaryAnchorText(root), start, start + quote.length);
}
/** Exact quotation is required. Context distinguishes repetitions; ambiguous matches stay unlinked. */
export function locateSummaryAnchor(
  text: string,
  anchor: SummaryCommentAnchor,
): { start: number; end: number } | null {
  if (!anchor.quote) return null;
  const hits: { start: number; score: number }[] = [];
  let start = text.indexOf(anchor.quote);
  while (start !== -1) {
    const end = start + anchor.quote.length;
    const left = text.slice(Math.max(0, start - CONTEXT), start);
    const right = text.slice(end, end + CONTEXT);
    let a = 0,
      b = 0;
    while (
      a < anchor.prefix.length &&
      a < left.length &&
      anchor.prefix[anchor.prefix.length - 1 - a] === left[left.length - 1 - a]
    )
      a++;
    while (b < anchor.suffix.length && b < right.length && anchor.suffix[b] === right[b]) b++;
    hits.push({ start, score: a + b });
    start = text.indexOf(anchor.quote, start + 1);
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.score - a.score);
  const best = hits[0]!;
  const contextLength = anchor.prefix.length + anchor.suffix.length;
  if (contextLength && best.score < Math.min(8, contextLength)) return null;
  if (hits.length > 1 && (best.score === 0 || best.score === hits[1]!.score)) return null;
  return { start: best.start, end: best.start + anchor.quote.length };
}
export function rangeForSummaryAnchor(
  root: HTMLElement,
  anchor: SummaryCommentAnchor,
): Range | null {
  const texts = nodes(root);
  const span = locateSummaryAnchor(texts.map((n) => n.data).join(""), anchor);
  if (!span) return null;
  const range = root.ownerDocument.createRange();
  let offset = 0;
  let found = false;
  for (const node of texts) {
    const next = offset + node.length;
    if (!found && span.start < next) {
      range.setStart(node, span.start - offset);
      found = true;
    }
    if (found && span.end <= next) {
      range.setEnd(node, span.end - offset);
      return range;
    }
    offset = next;
  }
  return null;
}
