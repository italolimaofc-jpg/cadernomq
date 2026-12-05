import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Markdown seguro (HTML cru é ignorado) com tabelas rolando dentro do próprio bloco. */
export function MarkdownView({ content }: { content: string }) {
  return (
    <div className="reading max-w-full space-y-3 [&_a]:text-primary-text [&_a]:underline [&_h1]:font-display [&_h1]:text-2xl [&_h2]:font-display [&_h2]:text-xl [&_h3]:font-semibold [&_img]:h-auto [&_img]:max-w-full [&_img]:rounded [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div
              className="max-w-full overflow-x-auto"
              role="region"
              aria-label="Tabela"
              tabIndex={0}
            >
              <table className="w-full border-collapse text-sm">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="border border-border bg-muted px-2 py-1 text-left">{children}</th>,
          td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
          a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
        }}
      >
        {content.trim() ? content : "*Este resumo ainda está vazio.*"}
      </ReactMarkdown>
    </div>
  );
}
