import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";

const schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "u", "mark", "span"],
  attributes: { ...defaultSchema.attributes, span: [["className", /^c-(ok|bad|warn|info)$/]] },
};

// Busca uma imagem ilustrativa real no Wikimedia Commons a partir de um termo.
function WikiImage({ term, alt }: { term: string; alt: string }) {
  const [img, setImg] = useState<{ src: string; page: string } | null | "none">(null);
  useEffect(() => {
    const u = `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=1&gsrsearch=${encodeURIComponent(term + " filetype:bitmap")}&prop=imageinfo&iiprop=url&iiurlwidth=640`;
    fetch(u).then((r) => r.json()).then((j) => {
      const p = Object.values(j?.query?.pages ?? {})[0] as { imageinfo?: { thumburl?: string; descriptionurl?: string }[] } | undefined;
      const i = p?.imageinfo?.[0];
      setImg(i?.thumburl ? { src: i.thumburl, page: i.descriptionurl ?? "" } : "none");
    }).catch(() => setImg("none"));
  }, [term]);
  if (img === null) return <span className="block text-xs text-muted-foreground">Carregando imagem…</span>;
  if (img === "none") return <span className="block text-xs text-muted-foreground">Imagem não encontrada: {alt}</span>;
  return (
    <figure className="my-2">
      <a href={img.page} target="_blank" rel="noreferrer"><img src={img.src} alt={alt} loading="lazy" className="max-h-72 rounded border border-border" /></a>
      <figcaption className="text-xs text-muted-foreground">{alt} · Wikimedia Commons</figcaption>
    </figure>
  );
}

// A IA escreve ![legenda](wiki:termo com espaços); o markdown não aceita
// espaços na URL, então codificamos o termo antes de renderizar.
function fixWikiImages(text: string) {
  return text.replace(/!\[([^\]]*)\]\(\s*wiki:([^)]+?)\s*\)/g, (_m, alt: string, term: string) =>
    `![${alt}](wiki:${encodeURIComponent(term.trim())})`);
}

export default function RichMessageMarkdown({ text }: { text: string }) {
  return (
    <div className="rich-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, schema] as const]}
        urlTransform={(u) => u}
        components={{
          table: ({ children }) => (
            <div
              className="max-w-full overflow-x-auto"
              role="region"
              aria-label="Tabela"
              tabIndex={0}
            >
              <table>{children}</table>
            </div>
          ),
          a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
          img: ({ src, alt }) => {
            const s = String(src ?? "");
            if (s.startsWith("wiki:")) return <WikiImage term={decodeURIComponent(s.slice(5))} alt={alt ?? ""} />;
            if (!/^https:\/\//.test(s)) return null;
            return <img src={s} alt={alt ?? ""} loading="lazy" className="max-h-72 rounded border border-border" />;
          },
        }}
      >{fixWikiImages(text)}</ReactMarkdown>
    </div>
  );
}
