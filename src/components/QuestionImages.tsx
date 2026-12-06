import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, Maximize2, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { registerNativeBack } from "@/lib/native-back";
import { cn } from "@/lib/utils";

export function QuestionImages({ images, questionNumber }: {
  images: readonly string[];
  questionNumber: number;
}) {
  const [current, setCurrent] = useState<number | null>(null);
  const [enlarged, setEnlarged] = useState(false);
  const [failed, setFailed] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const index = current ?? 0;
  const src = current === null ? undefined : images[current];
  const open = !!src;

  useEffect(() => {
    return open ? registerNativeBack(() => setCurrent(null)) : undefined;
  }, [open]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    el.scrollLeft = enlarged ? (el.scrollWidth - el.clientWidth) / 2 : 0;
    el.scrollTop = enlarged ? (el.scrollHeight - el.clientHeight) / 2 : 0;
  }, [current, enlarged]);

  function show(i: number) {
    if (i < 0 || i >= images.length) return;
    setFailed(false);
    setEnlarged(false);
    setCurrent(i);
  }

  if (!images.length) return null;

  return (
    <Dialog.Root open={open} onOpenChange={(value) => { if (!value) setCurrent(null); }}>
      <div className="mt-4 space-y-3">
        {images.map((image, i) => (
          <button
            key={image + i}
            type="button"
            aria-haspopup="dialog"
            aria-label={`Abrir imagem ${i + 1} em tela cheia`}
            className="relative block min-h-11 max-w-full cursor-zoom-in rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            onClick={(event) => { opener.current = event.currentTarget; show(i); }}
          >
            <img
              src={image}
              alt={`Imagem ${i + 1} da questão ${questionNumber}`}
              className="block h-auto max-h-[28rem] w-auto rounded-md border border-border object-contain"
              loading="lazy"
            />
            <span className="pointer-events-none absolute right-2 top-2 rounded-md border border-border bg-background/90 p-2 text-foreground" aria-hidden="true">
              <Maximize2 className="size-4" />
            </span>
          </button>
        ))}
      </div>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[99] bg-background" />
        <Dialog.Content
          className="fixed inset-x-0 top-0 z-[100] flex h-dvh min-w-0 flex-col overflow-hidden bg-background text-foreground"
          onOpenAutoFocus={(event) => { event.preventDefault(); close.current?.focus({ preventScroll: true }); }}
          onCloseAutoFocus={(event) => { event.preventDefault(); opener.current?.focus({ preventScroll: true }); }}
          onKeyDown={(event) => {
            if (enlarged || images.length < 2 || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
            event.preventDefault();
            event.stopPropagation();
            show(index + (event.key === "ArrowLeft" ? -1 : 1));
          }}
        >
          <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <div className="min-w-0">
              <Dialog.Title className="text-sm font-semibold">Imagens da questão {questionNumber}</Dialog.Title>
              <Dialog.Description className="text-xs text-muted-foreground" aria-live="polite">
                Imagem {index + 1} de {images.length}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button ref={close} type="button" variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Fechar imagem">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </header>
          <div className="relative min-h-0 min-w-0 flex-1">
            <div
              ref={viewport}
              className={cn("absolute inset-0 overscroll-contain", enlarged ? "overflow-auto" : "overflow-hidden")}
              {...(enlarged ? { tabIndex: 0, role: "region", "aria-label": "Imagem ampliada: role para ver os detalhes" } : {})}
            >
              {failed ? (
                <p role="alert" className="grid h-full place-items-center p-4 text-center text-muted-foreground">
                  Não foi possível carregar esta imagem.
                </p>
              ) : src && (
                <div className={cn("relative", enlarged ? "h-[200%] w-[200%]" : "size-full")}>
                  <img
                    key={index}
                    src={src}
                    alt={`Imagem ${index + 1} da questão ${questionNumber}`}
                    className="absolute inset-0 size-full object-contain"
                    onError={() => { setFailed(true); setEnlarged(false); }}
                    draggable={false}
                  />
                </div>
              )}
            </div>
          </div>
          <footer className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-border px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            {images.length > 1 && (
              <Button type="button" variant="outline" size="icon" className="size-11" aria-label="Imagem anterior" disabled={index === 0} onClick={() => show(index - 1)}>
                <ChevronLeft aria-hidden="true" />
              </Button>
            )}
            <Button type="button" variant="outline" className="min-h-11" disabled={failed} aria-pressed={enlarged} onClick={() => setEnlarged(!enlarged)}>
              {enlarged ? <ZoomOut aria-hidden="true" /> : <ZoomIn aria-hidden="true" />}
              {enlarged ? "Ajustar à tela" : "Ampliar"}
            </Button>
            {images.length > 1 && (
              <Button type="button" variant="outline" size="icon" className="size-11" aria-label="Próxima imagem" disabled={index + 1 === images.length} onClick={() => show(index + 1)}>
                <ChevronRight aria-hidden="true" />
              </Button>
            )}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
