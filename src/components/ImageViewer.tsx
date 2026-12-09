import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { registerNativeBack } from "@/lib/native-back";
import { cn } from "@/lib/utils";

export type GalleryImage = { src: string; alt: string; caption?: string | undefined };
export type GalleryRequest = { images: readonly GalleryImage[]; index: number; opener: HTMLElement };

export function ImageViewer({ request, title, onClose }: {
  request: GalleryRequest | null;
  title: string;
  onClose: () => void;
}) {
  const [view, setView] = useState<{ request: GalleryRequest | null; index: number; enlarged: boolean; failed: boolean } | null>(null);
  const state = view && view.request === request ? view : null;
  const index = state?.index ?? request?.index ?? 0;
  const enlarged = state?.enlarged ?? false;
  const failed = state?.failed ?? false;
  const images = request?.images ?? [];
  const src = images[index]?.src;
  const caption = images[index]?.caption;
  const open = !!src;
  const opener = useRef<HTMLElement | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const closeAction = useRef(onClose);
  closeAction.current = onClose;
  if (request) opener.current = request.opener;

  const dismiss = useCallback(() => {
    setView(null);
    closeAction.current();
  }, []);
  useEffect(() => {
    return open ? registerNativeBack(dismiss) : undefined;
  }, [open, dismiss]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    el.scrollLeft = enlarged ? (el.scrollWidth - el.clientWidth) / 2 : 0;
    el.scrollTop = enlarged ? (el.scrollHeight - el.clientHeight) / 2 : 0;
  }, [request, index, enlarged]);

  function show(i: number) {
    if (i < 0 || i >= images.length) return;
    setView({ request, index: i, enlarged: false, failed: false });
  }

  return (
    <Dialog.Root open={open} onOpenChange={value => { if (!value) dismiss(); }}>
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
              <Dialog.Title className="text-sm font-semibold">{title}</Dialog.Title>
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
                    alt={images[index]?.alt || `Imagem ${index + 1}`}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 size-full object-contain"
                    onError={() => { setView({ request, index, failed: true, enlarged: false }); }}
                    draggable={false}
                  />
                </div>
              )}
            </div>
          </div>
          {caption && (
            <p className="max-h-24 shrink-0 overflow-auto px-4 py-2 text-center text-sm text-muted-foreground [overflow-wrap:anywhere]">{caption}</p>
          )}
          <footer className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-border px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            {images.length > 1 && (
              <Button type="button" variant="outline" size="icon" className="size-11" aria-label="Imagem anterior" disabled={index === 0} onClick={() => show(index - 1)}>
                <ChevronLeft aria-hidden="true" />
              </Button>
            )}
            <Button type="button" variant="outline" className="min-h-11" disabled={failed} aria-pressed={enlarged} onClick={() => setView({ request, index, failed: false, enlarged: !enlarged })}>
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
