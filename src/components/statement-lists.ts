export type StatementSlice = { text: string; offset: number };
export type StatementBlock =
  | ({ kind: "text" } & StatementSlice)
  | { kind: "ul" | "ol"; items: StatementSlice[] };

const explicit = /^\s*(?:(?:[-*+]\s+(?=[\p{L}(])|-\s*(?=\p{Lu})|[•▪◦]\s*)\S|\d{1,3}(?:[.)]|\s*-)\s+\S)/u;
const roman = /^\s*(?:I{1,3}|IV|V|VI{1,3}|IX|X)(?:[.)]|\s*[\u2013\u2014-])\s+\S/u;
const explicitKind = (line: string): "ul" | "ol" | null => {
  if (roman.test(line)) return "ol";
  if (!explicit.test(line)) return null;
  return /^\s*\d/.test(line) ? "ol" : "ul";
};
const slice = (source: string, start: number, end: number): StatementSlice => ({
  text: source.slice(start, end), offset: start,
});

/** Recover a flattened list only after an introduction and at least two
 * explicit marker boundaries. Keep clinical hyphens, ranges and decimals intact. */
function inlineList(line: string, offset: number): StatementBlock[] | null {
  const markers = [...line.matchAll(/[:.;]\s+([-•▪◦]\s*(?=\p{Lu})|\d{1,3}[.)]\s+(?=\p{L}))/gu)];
  const start = markers.findIndex(m => m[0].startsWith(":"));
  if (start < 0) return null;
  const run = markers.slice(start);
  const first = run[0]!;
  const ordered = /^\d/.test(first[1]!);
  const kind = ordered ? "ol" : "ul";
  const candidates = run.filter(m => /^\d/.test(m[1]!) === ordered);
  if (candidates.length < 2 || candidates.length !== run.length) return null;
  if (ordered && !candidates.every((m, j) =>
    parseInt(m[1]!, 10) === parseInt(first[1]!, 10) + j)) return null;
  const positions = candidates.map(m => m.index! + m[0].indexOf(m[1]!));
  // A numbered marker at the end of a dosage, decimal or date is not a list.
  const command = /[.;]\s+(?=(?:Assinale|Marque|Indique|Selecione|Qual\s+(?:é|das|dos)|Com base nos|Considerando os|Na investiga\u00e7\u00e3o|Na an\u00e1lise)\b)/u.exec(line.slice(positions[positions.length - 1] ?? 0));
  const endItems = command ? positions[positions.length - 1]! + command.index + 1 : line.length;
  const items = positions.map((p, i) => slice(line, p, positions[i + 1] ?? endItems));
  if (items.some(item => !/\p{L}{2}/u.test(item.text))) return null;
  const before = slice(line, 0, positions[0]!);
  return [
    { kind: "text", text: before.text, offset },
    { kind, items: items.map(item => ({ text: item.text, offset: item.offset + offset })) },
    ...(endItems < line.length ? [{ kind: "text" as const, text: line.slice(endItems), offset: offset + endItems }] : []),
  ];
}

/** Display-only parsing. All slices retain original UTF-16 coordinates;
 * neither stored question text nor import metadata is changed. */
export function parseStatementLists(source: string): StatementBlock[] {
  const blocks: StatementBlock[] = [];
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let offset = 0;
  const pushText = (text: string, at: number) => {
    const previous = blocks[blocks.length - 1];
    if (previous?.kind === "text" && previous.offset + previous.text.length === at) previous.text += text;
    else blocks.push({ kind: "text", text, offset: at });
  };
  for (const [index, line] of lines.entries()) {
    const standaloneRoman = roman.test(line) && !roman.test(lines[index - 1] ?? "") && !roman.test(lines[index + 1] ?? "");
    const kind = standaloneRoman ? null : explicitKind(line);
    const previous = blocks[blocks.length - 1];
    if (kind) {
      const part = slice(source, offset, offset + line.length);
      if (previous?.kind === kind) previous.items.push(part);
      else blocks.push({ kind, items: [part] });
    } else {
      const inline = inlineList(line, offset);
      if (!inline) pushText(line, offset);
      else for (const block of inline) {
        if (block.kind === "text") pushText(block.text, block.offset);
        else blocks.push(block);
      }
    }
    offset += line.length;
  }
  return blocks;
}