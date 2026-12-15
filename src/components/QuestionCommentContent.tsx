import { Fragment, type ReactNode } from "react";
import { hasTable } from "./RichText";
import { RichMessage } from "./RichMessage";

const titles = ["Resumo do conteúdo", "Resolução", "Pontos-chave", "Atenção", "Fontes consultadas", "Referências para estudo"] as const;
type Title = typeof titles[number];
type Section = { title: Title; lines: string[] };

const titleAliases: Partial<Record<string, Title>> = {
  "ponto-chave": "Pontos-chave",
  "ponto-chave de prova": "Pontos-chave",
  "pontos-chave de prova": "Pontos-chave",
  "pontos-chave para prova": "Pontos-chave",
  "referência": "Fontes consultadas",
  "referências": "Fontes consultadas",
};

function findTitle(label: string): Title | undefined {
  const normalized = label.trim().replace(/:\s*$/, "").toLocaleLowerCase("pt-BR");
  return titles.find((value) => value.toLocaleLowerCase("pt-BR") === normalized) ?? (Object.hasOwn(titleAliases, normalized) ? titleAliases[normalized] : undefined);
}

function splitSections(text: string): Section[] | null {
  const sections: Section[] = [];
  for (const line of text.trim().split(/\r?\n/)) {
    const cleaned = line.trim().replace(/^#{1,6}\s+/, "");
    const standalone = cleaned.replace(/:\s*$/, "").replace(/^\*\*(.+?)\*\*$/, "$1");
    const labeled = /^(?:\*\*([^*]+?):\*\*|\*\*([^*]+?)\*\*\s*:|([^:*]+?)\s*:)\s*(\S.*)$/u.exec(cleaned);
    const title = findTitle(standalone) ?? (labeled ? findTitle(labeled[1] ?? labeled[2] ?? labeled[3] ?? "") : undefined);
    if (title && !sections.some((section) => section.title === title)) {
      sections.push({ title, lines: labeled ? [labeled[4]!] : [] });
    } else {
      if (!sections.length) return null;
      sections[sections.length - 1]!.lines.push(line);
    }
  }
  return sections.length >= 2 && sections[0]!.title === "Resumo do conteúdo" ? sections : null;
}

function splitOptionParagraph(line: string): string[] {
  // Legacy comments can put every alternative on one line, often with the correct one first.
  // Require a label at the start and distinct labels at sentence boundaries.
  const markers = [...line.matchAll(/(^\s*|[.!?;]\s+)(?=(?:\*\*)?([A-Z])\)(?:\*\*)?\s+)/gu)];
  if (markers.length < 2 || markers[0]!.index !== 0 || markers[0]![0].trim() ||
      new Set(markers.map((marker) => marker[2])).size !== markers.length) return [line];
  const starts = markers.map((marker) => marker.index + marker[0].length);
  const parts = starts.map((offset, index) => line.slice(offset, starts[index + 1]).trim());
  // Do not slice across an open Markdown emphasis span.
  if (parts.some((part) => (part.match(/(?<!\\)\*+/gu)?.join("").length ?? 0) % 2 !== 0 ||
      (part.match(/(?<!\\)\*{2,3}/gu)?.length ?? 0) % 2 !== 0)) return [line];
  return parts;
}

// Stored comments are text, not trusted HTML. Only these inline tokens become elements.
function inline(text: string, depth = 0): ReactNode {
  if (depth > 3) return text;
  const tokens = /(?<![\\*])\*\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*\*(?!\*)|(?<![\\*])\*\*([^*\n]+)\*\*(?!\*)|(?<![\\*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?!\*)|<u>([^<>\n]+)<\/u>|\[([^\]\n]+)\]\((https?:\/\/[^\s<>()]+)\)|(https?:\/\/[^\s<>"']+)/giu;
  const out: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(tokens)) {
    const index = match.index ?? 0;
    out.push(text.slice(end, index));
    const [, boldItalic, bold, italic, underline, label, markdownUrl, bareUrl] = match;
    if (boldItalic) out.push(<strong key={index} className="font-semibold text-foreground"><em>{inline(boldItalic, depth + 1)}</em></strong>);
    if (italic) out.push(<em key={index}>{inline(italic, depth + 1)}</em>);
    if (bold) out.push(<strong key={index} className="font-semibold text-foreground">{inline(bold, depth + 1)}</strong>);
    if (underline) out.push(<u key={index} className="underline-offset-4">{inline(underline, depth + 1)}</u>);
    if (markdownUrl || bareUrl) {
      const raw = markdownUrl ?? bareUrl ?? "";
      let href = bareUrl ? raw.replace(/[.,;:!?]+$/, "") : raw;
      while (bareUrl && href.endsWith(")") && href.split(")").length > href.split("(").length) href = href.slice(0, -1);
      try {
        const parsed = new URL(href);
        if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
        out.push(<a key={index} href={parsed.href} target="_blank" rel="noopener noreferrer" className="wrap-anywhere font-medium text-primary-text underline underline-offset-4">{label ?? href}</a>);
        if (bareUrl) out.push(raw.slice(href.length));
      } catch {
        out.push(match[0]);
      }
    }
    end = index + match[0].length;
  }
  out.push(text.slice(end));
  return out;
}

function CommentBody({ text, structured = false, separateOptions = false }: {
  text: string; structured?: boolean; separateOptions?: boolean;
}) {
  if (hasTable(text)) return <RichMessage text={text} />;
  if (!structured) return <p className="reading whitespace-pre-line wrap-break-word">{inline(text)}</p>;

  const groups: { list: boolean; lines: string[] }[] = [];
  const lines = text.trim().split(/\r?\n/);
  for (const line of separateOptions ? lines.flatMap(splitOptionParagraph) : lines) {
    const bullet = /^\s*[•*-]\s+(.+)$/.exec(line);
    if (bullet) {
      const last = groups[groups.length - 1];
      if (last?.list) last.lines.push(bullet[1]!);
      else groups.push({ list: true, lines: [bullet[1]!] });
    } else {
      groups.push({ list: false, lines: [line] });
    }
  }

  return <div className="reading space-y-2 wrap-break-word">
    {groups.map((group, index) => {
      if (group.list) return <ul key={index} className="list-disc space-y-1.5 pl-5">
        {group.lines.map((line, i) => <li key={i}>{inline(line)}</li>)}
      </ul>;
      const line = group.lines[0] ?? "";
      if (!line.trim()) return null;
      // Only split a plain label or a complete Markdown token around that label.
      // A bold phrase such as **A) Correta.** must reach inline() intact.
      const option = /^\s*(?:\*\*([A-Z]\)|[IVX]+[.)])\*\*|([A-Z]\)|[IVX]+[.)]))\s+(.+)$/u.exec(line);
      if (option) return <p key={index}><strong className="mr-1 font-semibold text-foreground">{option[1] ?? option[2]}</strong> {inline(option[3]!)}</p>;
      const answer = /^(Resposta (?:mais defensável|correta)|Gabarito)\s*:\s*(.+)$/iu.exec(line);
      if (answer) return <p key={index} className="border-l-2 border-primary pl-3 font-semibold text-foreground">{inline(line)}</p>;
      return <p key={index}>{inline(line)}</p>;
    })}
  </div>;
}

export function QuestionCommentContent({ text, embedded = false }: { text: string; embedded?: boolean }) {
  const sections = splitSections(text);
  if (!sections) return <CommentBody text={text} />;

  return <div className={embedded ? "space-y-5" : "space-y-5 rounded-xl border border-border bg-muted/25 px-3 py-4 sm:px-5"}>
    {sections.map(({ title, lines }) => {
      const body = lines.join("\n");
      if (!body.trim()) return <Fragment key={title}><h4 className="font-semibold text-foreground">{title}</h4></Fragment>;
      const notice = title === "Atenção";
      return (
        <section key={title} className={notice ? "rounded-lg border border-primary/25 bg-primary/5 px-3 py-3" : undefined}>
          <h4 className={notice
            ? "mb-2 font-semibold text-foreground"
            : "mb-2 font-semibold text-foreground underline decoration-primary/55 decoration-2 underline-offset-4"}>
            {title}
          </h4>
          <CommentBody text={body} structured separateOptions={title === "Resolução"} />
        </section>
      );
    })}
  </div>;
}
