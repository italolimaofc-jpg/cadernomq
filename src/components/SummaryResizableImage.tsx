import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { Columns2, Maximize2, RotateCcw } from "lucide-react";
import { useId, type MouseEvent } from "react";
import { useOpenSummaryImage } from "./SummaryImageGallery";
import type { GalleryImage } from "./ImageViewer";
import { Button } from "@/components/ui/button";
import { shortSummaryImageSource, summaryImageSource } from "@/lib/summary-image-source";
import { combineSummaryImages, splitSummaryImages, summaryImageRowAction } from "@/lib/summary-image-row";
import { MAX_SUMMARY_IMAGE_WIDTH, MIN_SUMMARY_IMAGE_WIDTH, summaryImageWidth } from "@/lib/summary-image-width";

export function SummaryResizableImage({ node, editor, getPos, selected, updateAttributes }: NodeViewProps) {
  const { src, alt, title, source: originalSource, widthPercent, caption } = node.attrs;
  const captionText = typeof caption === "string" ? caption : "";
  const source = summaryImageSource(originalSource) ?? summaryImageSource(src);
  const width = summaryImageWidth(widthPercent);
  const controlId = useId();
  const openImage = useOpenSummaryImage();
  const adjustable = editor.isEditable;
  const showControls = adjustable && selected;
  const label = width === null ? "Automática" : `${width}%`;
  const rowAction = showControls ? summaryImageRowAction(editor, getPos()) : null;

  function select() {
    const position = getPos();
    if (typeof position === "number") editor.commands.setNodeSelection(position);
  }

  function previewImage(event: MouseEvent<HTMLButtonElement>) {
    if (!openImage) return;
    const position = getPos();
    if (typeof position !== "number") return;
    const images: GalleryImage[] = [];
    let index = -1;
    editor.state.doc.descendants((item, pos) => {
      if (item.type.name !== "image" || typeof item.attrs["src"] !== "string" || !item.attrs["src"]) return;
      if (pos === position) index = images.length;
      images.push({
        src: item.attrs["src"],
        alt: typeof item.attrs["alt"] === "string" && item.attrs["alt"].trim() ? item.attrs["alt"] : `Imagem ${images.length + 1} do resumo`,
      });
    });
    if (index !== -1) openImage({ images, index, opener: event.currentTarget });
  }

  const image = <img src={src} alt={alt ?? ""} title={title ?? undefined} referrerPolicy="no-referrer" draggable={false} />;

  return (
    <NodeViewWrapper contentEditable={false} className="summary-image-node min-w-0">
      <figure
        data-summary-image="true"
        data-summary-image-width={width ?? undefined}
        style={width === null ? undefined : { width: `${width}%` }}
      >
        {adjustable ? (
          <button type="button" aria-label={alt ? `Ajustar imagem: ${alt}` : "Ajustar tamanho da imagem"}
            aria-expanded={showControls} aria-controls={showControls ? controlId : undefined}
            title="Ajustar tamanho da imagem" className="summary-image-trigger"
            onClick={select}>
            {image}
          </button>
        ) : image}
        <figcaption>
          {captionText.trim() && <p data-summary-image-caption="true">{captionText}</p>}
          Fonte: {source
            ? <a href={source} target="_blank" rel="noopener noreferrer" title={source}>{shortSummaryImageSource(source)}</a>
            : "não informada"}
          {adjustable && openImage && (
            <Button type="button" variant="ghost" size="icon" className="ml-1 inline-flex size-11 align-middle"
              title="Abrir imagem em tela cheia" aria-haspopup="dialog"
              aria-label={alt ? `Abrir imagem em tela cheia: ${alt}` : "Abrir imagem em tela cheia"}
              onMouseDown={event => event.preventDefault()} onClick={previewImage}>
              <Maximize2 aria-hidden="true" />
            </Button>
          )}
        </figcaption>
      </figure>
      {showControls && (
        <div id={controlId} className="mb-4 flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border bg-card p-2"
          role="group" aria-label="Ajustar tamanho da imagem">
          <label className="flex min-w-0 flex-1 basis-44 flex-wrap items-center gap-x-2 text-sm">
            <span>Largura da imagem</span>
            <input type="range" className="min-h-11 min-w-24 flex-1 accent-primary"
              min={MIN_SUMMARY_IMAGE_WIDTH} max={MAX_SUMMARY_IMAGE_WIDTH} step={1}
              value={width ?? MAX_SUMMARY_IMAGE_WIDTH} aria-valuetext={label}
              onChange={event => {
                const value = summaryImageWidth(event.currentTarget.valueAsNumber);
                if (value !== null) updateAttributes({ widthPercent: value });
              }} />
            <span className="tabular-nums text-muted-foreground" aria-hidden="true">{label}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" className="min-h-10"
              disabled={width === MAX_SUMMARY_IMAGE_WIDTH}
              onClick={() => updateAttributes({ widthPercent: MAX_SUMMARY_IMAGE_WIDTH })}>100%</Button>
            <Button type="button" variant="outline" size="sm" className="min-h-10"
              disabled={width === null} onClick={() => updateAttributes({ widthPercent: null })}>
              <RotateCcw aria-hidden="true" /> Automático
            </Button>
            <Button type="button" variant="outline" size="sm" className="min-h-10"
              disabled={rowAction === null} onClick={() => {
                const pos = getPos();
                if (typeof pos !== "number") return;
                if (rowAction === "combine") combineSummaryImages(editor, pos);
                else if (rowAction === "split") splitSummaryImages(editor, pos);
              }}>
              <Columns2 aria-hidden="true" /> {rowAction === "split" ? "Separar imagens" : "Lado a lado"}
            </Button>
          </div>
          <label className="flex w-full min-w-0 flex-col gap-1 text-sm">
            <span>Legenda da imagem</span>
            <textarea rows={2} className="field min-w-0 w-full resize-y"
              placeholder="Escreva uma legenda (opcional)"
              value={captionText}
              onChange={event => updateAttributes({ caption: event.currentTarget.value || null })} />
          </label>
          {rowAction === null && (
            <p className="w-full text-xs text-muted-foreground">Coloque duas imagens seguidas, sem texto entre elas, para juntar.</p>
          )}
        </div>
      )}
    </NodeViewWrapper>
  );
}
