import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen, ListTree, Maximize2, Minimize2, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { registerNativeBack } from "@/lib/native-back";
import { cn } from "@/lib/utils";
import { SummaryOutline } from "./SummaryOutline";

export function SummaryWorkspace({
  open, fullscreen, title, description = "Resumo aberto dentro da Área de Estudo.", wide, reading = false, outlineOpen = false, onOutlineChange, onFullscreenChange, onClose, onRestoreFocus, actions, children, commentsPanel, onCloseComments,
}: {
  open: boolean;
  fullscreen: boolean;
  title: string;
  description?: string;
  wide?: boolean;
  reading?: boolean;
  outlineOpen?: boolean;
  onOutlineChange?: (value: boolean) => void;
  onFullscreenChange: (value: boolean) => void;
  onClose: () => void;
  onRestoreFocus: () => void;
  actions?: ReactNode;
  commentsPanel?: ReactNode;
  onCloseComments?: (() => void) | undefined;
  children: ReactNode;
}) {
  const [showTitle, setShowTitle] = useState(false);
  const initial = useRef<HTMLHeadingElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const outlineId = useId();
  const back = useRef<() => void>(() => {});
  back.current = () => {
    const expanded = content.current?.querySelector<HTMLButtonElement>('.summary-toolbar button[aria-label="Mais ferramentas"][aria-expanded="true"]');
    if (expanded && expanded.offsetWidth) {
      expanded.click();
      expanded.focus();
      return;
    }
    const menu = content.current?.querySelector("[data-summary-slash-menu]");
    if (menu) {
      menu.dispatchEvent(new Event("summary-slash:dismiss", { bubbles: true }));
    } else if (commentsPanel && onCloseComments) {
      onCloseComments();
    } else if (fullscreen) {
      onFullscreenChange(false);
    } else {
      onClose();
    }
  };

  useEffect(() => {
    if (!open) { setShowTitle(false); return; }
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
            <div className="flex min-w-0 flex-1 items-center gap-1 text-muted-foreground">
              <BookOpen aria-hidden="true" className="hidden size-4 shrink-0 text-primary-text sm:block" />
              <Dialog.Title ref={initial} tabIndex={-1} className="min-w-0 text-sm font-semibold outline-none">
                <button type="button" className="block min-h-11 w-full truncate text-left underline decoration-dotted underline-offset-4"
                  aria-expanded={showTitle} onClick={() => setShowTitle(!showTitle)}>{title}</button>
              </Dialog.Title>
            </div>
            <Dialog.Description className="sr-only">{description}</Dialog.Description>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {actions}
              {onOutlineChange && (
                <Button type="button" variant={outlineOpen ? "secondary" : "ghost"} size="icon" className="size-11"
                  aria-label="Sumário" title="Sumário" aria-expanded={outlineOpen}
                  aria-controls={outlineOpen ? outlineId : undefined} onClick={() => onOutlineChange(!outlineOpen)}>
                  <ListTree aria-hidden="true" />
                </Button>
              )}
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
          {showTitle && <p tabIndex={0} className="max-h-[25dvh] shrink-0 overflow-auto border-b border-border px-4 py-2 text-sm [overflow-wrap:anywhere]">{title}</p>}
          <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <div ref={viewport} className={cn(
            "min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain",
            fullscreen && reading && "lg:[scrollbar-gutter:stable_both-edges]",
          )}>
            <div className={cn(
              "mx-auto min-w-0 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:pt-9",
              fullscreen
                ? cn(
                    "px-[clamp(1rem,5vw,6rem)]",
                    reading && !commentsPanel && "lg:w-[clamp(60rem,70%,84rem)] lg:max-w-[calc(100%_-_4rem)] lg:px-0",
                    reading && !!commentsPanel && "max-w-4xl",
                  )
                : cn("px-4 sm:px-8", wide || outlineOpen ? "max-w-[96rem]" : "max-w-4xl"),
              outlineOpen && "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-6",
            )}>
              {outlineOpen && (
                <div className="min-w-0 lg:sticky lg:top-2 lg:order-2">
                  <SummaryOutline id={outlineId} content={content} viewport={viewport} />
                </div>
              )}
              <div ref={content} className="min-w-0">{children}</div>
            </div>
          </div>
          {commentsPanel && <aside className="summary-comment-panel">{commentsPanel}</aside>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

