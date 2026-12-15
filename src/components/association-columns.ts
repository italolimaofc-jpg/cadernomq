type Slice = { text: string; offset: number };
type Column = { title: Slice; subtitle?: Slice | undefined; items: Slice[] };

function slice(text: string, offset: number, end: number): Slice {
  const raw = text.slice(offset, end);
  const start = raw.trimStart();
  return { text: start.trimEnd(), offset: offset + raw.length - start.length };
}

/** Detect only explicitly headed lists, without using an answer or pairing rows. */
export function parseAssociationColumns(text: string): { before: Slice; columns: [Column, Column]; after: Slice } | null {
  const headings = [...text.matchAll(/\bcoluna[ \t]+(II|I|1|2|A|B)(?:[ \t]*[:–—-]|(?=[ \t]*(?:\r?\n|$)))/giu)]
    .filter((match) => {
      const prefix = text.slice(0, match.index);
      return !prefix.trim() || /(?:[\r\n;:.!?])[ \t]*$/.test(prefix);
    });
  if (headings.length !== 2) return null;
  const [first, second] = headings;
  if (!first?.[1] || !second?.[1]) return null;
  if (!["I:II", "1:2", "A:B"].includes(first[1].toUpperCase() + ":" + second[1].toUpperCase())) return null;

  const secondEnd = second.index + second[0].length;
  const secondBody = text.slice(secondEnd);
  const footer = /(?:^|\r?\n|[.;!?])[ \t]*(?=(?:assinale\b|marque\b|indique\b|(?:a[ \t]+)?(?:ordem|sequência)[ \t]+(?:da|de|correta|está|é|obtida)(?=[\s:,.!?]|$))[^\r\n]*)/iu.exec(secondBody);
  const end = footer ? secondEnd + footer.index + footer[0].length : text.length;

  const readColumn = (heading: RegExpMatchArray, start: number, stop: number): Column | null => {
    const value = slice(text, start, stop);
    const labels = [...value.text.matchAll(/(?:^|[\r\n;.]|[ \t](?=\([ \t]*\)))[ \t]*(?=(?:\d{1,2}[ \t]*[.)\-–—]|[A-Z][ \t]*[.)\-–—])[ \t]+|\([ \t]*\)[ \t]*)/gmu)]
      .map((m) => m.index + m[0].length);
    const labelled = labels.length >= 2;
    const subtitle = labelled && labels[0]! > 0 ? slice(text, value.offset, value.offset + labels[0]!) : undefined;
    const starts = labelled
      ? [...new Set(labels)]
      : [0, ...[...value.text.matchAll(/(?:\r?\n|;)(?=\s*\S)/gu)].map((m) => m.index + m[0].length)];
    const parts = starts.map((v, i) => slice(text, value.offset + v, value.offset + (starts[i + 1] ?? value.text.length))).filter((v) => !!v.text);
    if (parts.length < 2) return null;
    return { title: slice(text, heading.index!, heading.index! + heading[0].length), subtitle, items: parts };
  };
  const left = readColumn(first, first.index + first[0].length, second.index);
  const right = readColumn(second, secondEnd, end);
  if (!left || !right) return null;
  return { before: slice(text, 0, first.index), columns: [left, right], after: slice(text, end, text.length) };
}
