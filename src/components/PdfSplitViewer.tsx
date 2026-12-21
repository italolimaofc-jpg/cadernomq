import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus, Scan } from "lucide-react";
import { Button } from "@/components/ui/button";
import { openPdf } from "@/lib/pdf";

type OpenPdf = Awaited<ReturnType<typeof openPdf>>;
type PdfDocument = OpenPdf["doc"];

const MIN_ZOOM = 50;
const MAX_ZOOM = 250;
const ZOOM_STEP = 25;
const MAX_CANVAS_PIXELS = 6_000_000;

export function PdfSplitViewer({
  file,
  initialPage = 1,
  onPageChange,
}: {
  file: File;
  initialPage?: number;
  onPageChange?: (page: number) => void;
}) {
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [pageNumber, setPageNumber] = useState(() => Math.max(1, initialPage));
  const [zoom, setZoom] = useState(100);
  const [openError, setOpenError] = useState(false);
  const [renderState, setRenderState] = useState<"loading" | "ready" | "error">("loading");
  const viewportRef = useRef<HTMLDivElement>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(0);

  useEffect(() => {
    let active = true;
    let opened: OpenPdf | undefined;
    void openPdf(file)
      .then((document) => {
        if (!active) {
          void document.destroy().catch(() => {});
          return;
        }
        opened = document;
        setPageNumber((current) => Math.min(current, document.doc.numPages));
        setDoc(document.doc);
      })
      .catch(() => {
        if (active) setOpenError(true);
      });
    return () => {
      active = false;
      if (opened) void opened.destroy().catch(() => {});
    };
  }, [file]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const resize = new ResizeObserver(() => setAvailableWidth(viewport.clientWidth));
    resize.observe(viewport);
    setAvailableWidth(viewport.clientWidth);
    return () => resize.disconnect();
  }, []);

  useEffect(() => {
    if (!doc || availableWidth === 0) return;
    const output = outputRef.current;
    if (!output) return;
    let active = true;
    let cancelRender: (() => void) | undefined;
    let canvas: HTMLCanvasElement | undefined;
    setRenderState("loading");

    async function render(currentDoc: PdfDocument, target: HTMLDivElement) {
      const page = await currentDoc.getPage(pageNumber);
      if (!active) return;
      const base = page.getViewport({ scale: 1 });
      const cssScale = (Math.max(1, availableWidth - 16) / base.width) * (zoom / 100);
      const cssViewport = page.getViewport({ scale: cssScale });
      const pixelRatio = Math.min(
        window.devicePixelRatio || 1,
        4096 / Math.max(cssViewport.width, cssViewport.height),
        Math.sqrt(MAX_CANVAS_PIXELS / (cssViewport.width * cssViewport.height)),
      );
      const viewport = page.getViewport({ scale: cssScale * pixelRatio });
      canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      canvas.style.width = `${Math.round(cssViewport.width)}px`;
      canvas.style.height = `${Math.round(cssViewport.height)}px`;
      canvas.style.marginInline = "auto";
      canvas.className = "max-w-none";
      canvas.setAttribute("aria-hidden", "true");
      const canvasContext = canvas.getContext("2d");
      if (!canvasContext) throw new Error("Canvas indisponível");
      const task = page.render({ canvas, canvasContext, viewport });
      cancelRender = () => task.cancel();
      try {
        await task.promise;
        if (!active) return;
        target.replaceChildren(canvas);
        setRenderState("ready");
      } finally {
        page.cleanup();
      }
    }

    void render(doc, output).catch(() => {
      if (active) setRenderState("error");
    });
    return () => {
      active = false;
      cancelRender?.();
      output.replaceChildren();
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [doc, pageNumber, zoom, availableWidth]);

  const pages = doc?.numPages ?? 0;
  const [requestedPage, setRequestedPage] = useState("");
  function go(next: number) {
    if (!pages || !Number.isInteger(next)) return;
    const page = Math.max(1, Math.min(pages, next));
    if (page === pageNumber) return;
    setPageNumber(page);
    onPageChange?.(page);
  }

  return (
    <section
      aria-label="Leitor de PDF"
      className="min-w-0 overflow-hidden rounded-md border border-border bg-card"
    >
      <header className="space-y-2 border-b border-border p-2">
        <h3 className="break-all text-sm font-semibold" title={file.name}>
          {file.name}
        </h3>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="outline"
            className="size-11 p-0"
            aria-label="Página anterior"
            disabled={!pages || pageNumber <= 1}
            onClick={() => go(pageNumber - 1)}
          >
            <ChevronLeft />
          </Button>
          <span className="px-1 text-sm tabular-nums" aria-live="polite">
            {pages ? `Página ${pageNumber} de ${pages}` : "Páginas"}
          </span>
          <Button
            type="button"
            variant="outline"
            className="size-11 p-0"
            aria-label="Próxima página"
            disabled={!pages || pageNumber >= pages}
            onClick={() => go(pageNumber + 1)}
          >
            <ChevronRight />
          </Button>
          {onPageChange && pages > 1 && (
            <>
              <input
                aria-label="Número da página"
                inputMode="numeric"
                placeholder="Página"
                value={requestedPage}
                className="field h-11 !w-20 text-sm"
                onChange={(event) =>
                  setRequestedPage(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter" && requestedPage) {
                    event.preventDefault();
                    go(Number(requestedPage));
                    setRequestedPage("");
                  }
                }}
              />
              <Button
                type="button"
                variant="ghost"
                className="min-h-11"
                disabled={!requestedPage}
                onClick={() => {
                  go(Number(requestedPage));
                  setRequestedPage("");
                }}
              >
                Ir
              </Button>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="outline"
            className="size-11 p-0"
            aria-label="Diminuir zoom"
            disabled={!pages || zoom <= MIN_ZOOM}
            onClick={() => setZoom((value) => Math.max(MIN_ZOOM, value - ZOOM_STEP))}
          >
            <Minus />
          </Button>
          <span aria-live="polite" className="min-w-11 text-center text-xs tabular-nums">
            {zoom}%
          </span>
          <Button
            type="button"
            variant="outline"
            className="size-11 p-0"
            aria-label="Aumentar zoom"
            disabled={!pages || zoom >= MAX_ZOOM}
            onClick={() => setZoom((value) => Math.min(MAX_ZOOM, value + ZOOM_STEP))}
          >
            <Plus />
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="min-h-10"
            disabled={!pages}
            onClick={() => setZoom(100)}
          >
            <Scan />
            Ajustar à largura
          </Button>
        </div>
      </header>
      <div
        ref={viewportRef}
        className="max-h-[65dvh] min-w-0 overflow-auto overscroll-contain bg-muted [scrollbar-gutter:stable]"
      >
        {openError ? (
          <p role="alert" className="p-3 text-sm text-destructive">
            Não foi possível abrir o PDF. Confira se o arquivo está protegido ou danificado.
          </p>
        ) : !doc || renderState === "loading" ? (
          <p role="status" className="p-3 text-sm text-muted-foreground">
            Carregando página do PDF…
          </p>
        ) : renderState === "error" ? (
          <p role="alert" className="p-3 text-sm text-destructive">
            Não foi possível exibir esta página.
          </p>
        ) : null}
        <div
          ref={outputRef}
          role={renderState === "ready" ? "img" : undefined}
          aria-label={renderState === "ready" ? `Imagem da página ${pageNumber} do PDF` : undefined}
          className={renderState === "ready" ? "w-max min-w-full p-2" : "hidden"}
        />
      </div>
    </section>
  );
}
