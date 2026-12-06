import { useMemo, useRef, useState, type MouseEvent } from "react";
import { unified } from "unified";
import rehypeParse from "rehype-parse";
import rehypeStringify from "rehype-stringify";
import type { Element, Root, RootContent } from "hast";
import { toSummaryHtml } from "@/lib/summary-content";
import { ImageViewer, type GalleryImage, type GalleryRequest } from "./ImageViewer";

import { SummaryReadingHighlights } from "./SummaryReadingHighlights";

const htmlTools = unified().use(rehypeParse, { fragment: true }).use(rehypeStringify);
const control = (index: number, child: RootContent, linked = false): Element => ({
  type: "element",
  tagName: "button",
  properties: {
    type: "button",
    className: [linked ? "summary-image-view-link" : "summary-image-view"],
    ariaHasPopup: "dialog",
    ariaLabel: `Abrir imagem ${index + 1} em tela cheia`,
    dataSummaryImageIndex: index,
  },
  children: (linked ? [child] : [child, {
    type: "element", tagName: "span", properties: { className: ["summary-image-expand-icon"], ariaHidden: "true" },
    children: [{ type: "text", value: "⤢" }],
  }]) as Element["children"],
});

/** Only the already-sanitized copy for reading gets interactive controls. */
function withImageControls(content: string) {
  const html = toSummaryHtml(content);
  const images: GalleryImage[] = [];
  if (!/<img\b/i.test(html)) return { html, images };
  const tree = htmlTools.parse(html);
  function wrap(parent: Root | Element, linked?: number[]) {
    const next: RootContent[] = [];
    for (const child of parent.children) {
      if (child.type !== "element") { next.push(child); continue; }
      const { src, alt } = child.properties;
      if (child.tagName === "img" && typeof src === "string" && src.trim()) {
        const index = images.push({ src, alt: typeof alt === "string" && alt.trim() ? alt : `Imagem ${images.length + 1} do resumo` }) - 1;
        if (linked) { linked.push(index); next.push(child); }
        else next.push(control(index, child));
      } else if (child.tagName === "a" && !linked) {
        // Keep an existing link actionable rather than nesting buttons in it.
        const indices: number[] = [];
        wrap(child, indices);
        next.push(child, ...indices.map(index => control(index, {
          type: "text", value: indices.length > 1 ? `Ampliar imagem ${index + 1}` : "Ampliar imagem",
        }, true)));
      } else {
        wrap(child, linked);
        next.push(child);
      }
    }
    parent.children = next as typeof parent.children;
  }
  wrap(tree);
  return { html: htmlTools.stringify(tree), images };
}

export function SummaryReader({ content, fullWidth = false }: { content: string; fullWidth?: boolean }) {
  const { html, images } = useMemo(() => withImageControls(content), [content]);
  const markup = useMemo(() => ({ __html: html }), [html]);
  const reader = useRef<HTMLDivElement>(null);
  const [request, setRequest] = useState<GalleryRequest | null>(null);

  function viewImage(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof globalThis.Element)) return;
    const button = event.target.closest<HTMLButtonElement>("button[data-summary-image-index]");
    if (!button || !event.currentTarget.contains(button)) return;
    const index = Number(button.dataset["summaryImageIndex"]);
    if (Number.isInteger(index) && images[index]) setRequest({ images, index, opener: button });
  }

  if (!content.trim()) return <p className="text-muted-foreground">Este resumo ainda está vazio.</p>;
  return (
    <>
      <SummaryReadingHighlights key={html} reader={reader} fullWidth={fullWidth}>
        <div
          ref={reader}
          className="summary-prose min-w-0"
          onClick={images.length ? viewImage : undefined}
          dangerouslySetInnerHTML={markup}
        />
      </SummaryReadingHighlights>
      <ImageViewer request={request} title="Imagens do resumo" onClose={() => setRequest(null)} />
    </>
  );
}
