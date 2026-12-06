import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen, Maximize2, Minimize2, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { registerNativeBack } from "@/lib/native-back";
import { cn } from "@/lib/utils";

export function SummaryWorkspace({
  open, fullscreen, title, wide, onFullscreenChange, onClose, onRestoreFocus, actions, children,
}: {
  open: boolean;
  fullscreen: boolean;
  title: string;
  wide?: boolean;
  onFullscreenChange: (value: boolean) => void;
  onClose: () => void;
  onRestoreFocus: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const initial = useRef<HTMLHeadingElement>(null);
  const back = useRef<() => void>(() => {});
  back.current = () => { if (fullscreen) onFullscreenChange(false); else onClose(); };

  useEffect(() => {
    if (!open) return undefined;
    return registerNativeBack(() => back.current());
  }, [open]);

  return (
    <Dialog.Root open={open}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-background/80" />
        <Dialog.Content
          data-fullscreen={fullscreen ? "true" : "false"}
          className={cn(
            "fixed z-[91] flex min-w-0 flex-col overflow-hidden border-border bg-background text-foreground",
            fullscreen
              ? "inset-0 h-dvh w-full max-w-none"
              : "inset-x-2 top-1/2 mx-auto h-[calc(100dvh-1rem)] max-w-[70rem] -translate-y-1/2 rounded-xl border shadow-2xl sm:inset-x-6 sm:h-[min(86dvh,58rem)]",
          )}
          onOpenAutoFocus={event => { event.preventDefault(); initial.current?.focus({ preventScroll: true }); }}
          onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }}
          onInteractOutside={event => event.preventDefault()}
          onEscapeKeyDown={event => { if (!event.defaultPrevented) { event.preventDefault(); back.current(); } }}
        >
          <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2 sm:px-5" style={fullscreen ? { paddingTop: "max(0.5rem, env(safe-area-inset-top))" } : undefined}>
            <div className="flex min-w-0 flex-1 items-center gap-2 text-muted-foreground">
              <BookOpen aria-hidden="true" className="size-4 shrink-0 text-primary-text" />
              <Dialog.Title ref={initial} tabIndex={-1} className="truncate text-sm font-semibold outline-none">{title}</Dialog.Title>
            </div>
            <Dialog.Description className="sr-only">Resumo aberto dentro da Área de Estudo.</Dialog.Description>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {actions}
              <Button type="button" variant="ghost" size="icon" className="size-11"
                aria-label={fullscreen ? "Sair da tela cheia" : "Tela cheia"}
                title={fullscreen ? "Sair da tela cheia" : "Tela cheia"}
                aria-pressed={fullscreen} onClick={() => onFullscreenChange(!fullscreen)}>
                {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
              </Button>
              <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Fechar resumo" title="Fechar resumo" onClick={onClose}>
                <X aria-hidden="true" />
              </Button>
            </div>
          </header>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
            <div className={cn(
              "mx-auto min-w-0 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-8 sm:pt-9",
              fullscreen ? "max-w-none sm:px-6" : wide ? "max-w-[96rem]" : "max-w-4xl",
            )}>
              {children}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
