import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { Element, Root, RootContent } from "hast";
import { stringifySummaryTree, toSummaryTree } from "@/lib/summary-content";
import { ImageViewer, type GalleryImage, type GalleryRequest } from "./ImageViewer";

import { SummaryCommentComposer, SummaryCommentMarks, SummaryReadingFlashcard, type CommentReaderOptions } from "./SummaryComments";
import type { SummaryCommentAnchor } from "@/lib/summary-comment-anchor";
import { SummaryReadingHighlights } from "./SummaryReadingHighlights";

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
  const tree = toSummaryTree(content);
  const images: GalleryImage[] = [];
  function wrap(parent: Root | Element, linked?: number[]) {
    const next: RootContent[] = [];
    for (const child of parent.children) {
      if (child.type !== "element") { next.push(child); continue; }
      const { src, alt } = child.properties;
      if (child.tagName === "img" && typeof src === "string" && src.trim()) {
        const index = images.push({ src, alt: typeof alt === "string" && alt.trim() ? alt : `Imagem ${images.length + 1} do resumo` }) - 1;
        child.properties.loading = index === 0 ? "eager" : "lazy";
        child.properties.decoding = "async";
        if (index === 0) child.properties.fetchPriority = "high";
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
  return { html: stringifySummaryTree(tree), images };
}

export function SummaryReader({ content, fullWidth = false, comments }: { content: string; fullWidth?: boolean; comments?: CommentReaderOptions | undefined }) {
  const { html, images } = useMemo(() => withImageControls(content), [content]);
  const markup = useMemo(() => ({ __html: html }), [html]);
  const reader = useRef<HTMLDivElement>(null);
  const commentRoot = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<SummaryCommentAnchor | null>(null);
  const [flashcard, setFlashcard] = useState<string | null>(null);
  const [request, setRequest] = useState<GalleryRequest | null>(null);

  useEffect(() => {
    const tables = reader.current?.querySelectorAll("table");
    if (!tables?.length || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const measure = () => {
      for (const target of tables) {
        const wide = target.scrollWidth > target.clientWidth + 1;
        target.toggleAttribute("data-wide", wide);
        if (wide) {
          target.setAttribute("tabindex", "0");
          target.setAttribute("aria-label", "Tabela com rolagem horizontal");
        } else {
          target.removeAttribute("tabindex");
          target.removeAttribute("aria-label");
        }
      }
    };
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    tables.forEach(table => observer.observe(table));
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [html]);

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
      <SummaryReadingHighlights key={html} reader={reader} fullWidth={fullWidth}
        onComment={comments ? setDraft : undefined} onFlashcard={comments ? setFlashcard : undefined}>
        <div ref={commentRoot} className={comments?.notes.length ? "summary-comment-reader relative min-w-0" : "relative min-w-0"}>
        <div
          ref={reader}
          className="summary-prose min-w-0"
          onClick={images.length ? viewImage : undefined}
          dangerouslySetInnerHTML={markup}
        />
        {comments && <SummaryCommentMarks reader={reader} root={commentRoot} options={comments} layout={fullWidth} />}
        </div>
      </SummaryReadingHighlights>
      {comments && draft && <SummaryCommentComposer anchor={draft} create={comments.create} onClose={() => setDraft(null)} onSaved={id => { setDraft(null); comments.open(id); }} />}
      {comments && flashcard !== null && <SummaryReadingFlashcard quote={flashcard} area={comments.area} subject={comments.subject} close={() => setFlashcard(null)} />}
      <ImageViewer request={request} title="Imagens do resumo" onClose={() => setRequest(null)} />
    </>
  );
}

