import { Fragment, type ReactNode } from "react";
import { hasTable } from "./RichText";
import { RichMessage } from "./RichMessage";

const titles = ["Resumo do conteúdo", "Resolução", "Pontos-chave", "Atenção", "Fontes consultadas", "Referências para estudo"] as const;
type Title = typeof titles[number];
type Section = { title: Title; lines: string[] };

function splitSections(text: string): Section[] | null {
  const sections: Section[] = [];
  for (const line of text.trim().split(/\r?\n/)) {
    const label = line.trim().replace(/^#{1,6}\s+/, "").replace(/:\s*$/, "")
      .replace(/^\*\*(.+?)\*\*$/, "$1").replace(/:$/, "");
    const title = titles.find((value) => value.toLocaleLowerCase("pt-BR") === label.toLocaleLowerCase("pt-BR"));
    if (title && !sections.some((section) => section.title === title)) {
      sections.push({ title, lines: [] });
    } else {
      if (!sections.length) return null;
      sections[sections.length - 1].lines.push(line);
    }
  }
  return sections.length >= 2 && sections[0].title === "Resumo do conteúdo" ? sections : null;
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
      const raw = markdownUrl ?? bareUrl;
      let href = bareUrl ? raw.replace(/[.,;:!?]+$/, "") : raw;
      while (bareUrl && href.endsWith(")") && href.split(")").length > href.split("(").length) href = href.slice(0, -1);
      try {
        const parsed = new URL(href);
        if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
        out.push(<a key={index} href={parsed.href} target="_blank" rel="noopener noreferrer" className="wrap-anywhere font-medium text-primary underline underline-offset-4">{label ?? href}</a>);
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

function CommentBody({ text, structured = false }: { text: string; structured?: boolean }) {
  if (hasTable(text)) return <RichMessage text={text} />;
  if (!structured) return <p className="reading whitespace-pre-line wrap-break-word">{inline(text)}</p>;

  const groups: { list: boolean; lines: string[] }[] = [];
  for (const line of text.trim().split(/\r?\n/)) {
    const bullet = /^\s*[•*-]\s+(.+)$/.exec(line);
    if (bullet) {
      const last = groups[groups.length - 1];
      if (last?.list) last.lines.push(bullet[1]);
      else groups.push({ list: true, lines: [bullet[1]] });
    } else {
      groups.push({ list: false, lines: [line] });
    }
  }

  return <div className="reading space-y-2 wrap-break-word">
    {groups.map((group, index) => {
      if (group.list) return <ul key={index} className="list-disc space-y-1.5 pl-5">
        {group.lines.map((line, i) => <li key={i}>{inline(line)}</li>)}
      </ul>;
      const line = group.lines[0];
      if (!line.trim()) return null;
      // Only split a plain label or a complete Markdown token around that label.
      // A bold phrase such as **A) Correta.** must reach inline() intact.
      const option = /^\s*(?:\*\*([A-Z]\)|[IVX]+[.)])\*\*|([A-Z]\)|[IVX]+[.)]))\s+(.+)$/u.exec(line);
      if (option) return <p key={index}><strong className="mr-1 font-semibold text-foreground">{option[1] ?? option[2]}</strong> {inline(option[3])}</p>;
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
          <CommentBody text={body} structured />
        </section>
      );
    })}
  </div>;
}
