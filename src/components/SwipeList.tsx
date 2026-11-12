import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";

type Props = {
  className?: string;
  children: ReactNode;
  /** Changing this jumps back to the first question (e.g. page number). */
  resetKey?: string | number;
  page?: number;
  totalPages?: number;
  onNextPage?: () => void;
  onPrevPage?: () => void;
  /** Number of questions before this list (for absolute numbering). */
  offset?: number;
};

/** Question list; on phones it is a one-per-screen pager with swipe and a counter bar. */
export function SwipeList({ className, children, resetKey, page, totalPages, onNextPage, onPrevPage, offset = 0 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mobile = useIsMobile();
  const [i, setI] = useState(0);
  const [n, setN] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || !mobile) return;
    const upd = () => { setN(el.children.length); setI(Math.min(el.children.length - 1, Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))); };
    upd();
    el.addEventListener("scroll", upd, { passive: true });
    const mo = new MutationObserver(upd); mo.observe(el, { childList: true });
    return () => { el.removeEventListener("scroll", upd); mo.disconnect(); };
  }, [mobile]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !mobile) return;
    el.scrollTo({ left: 0, behavior: "instant" as ScrollBehavior });
    setI(0);
  }, [resetKey, mobile]);
  const top = () => {
    const el = ref.current; if (!el) return;
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 80), behavior: "smooth" });
  };
  const multi = (totalPages ?? 1) > 1 && page !== undefined;
  const hasNext = multi && page! < totalPages! - 1 && !!onNextPage;
  const hasPrev = multi && page! > 0 && !!onPrevPage;
  const go = (d: number) => {
    const el = ref.current; if (!el) return;
    if (d > 0 && i >= n - 1) { if (hasNext) onNextPage!(); return; }
    if (d < 0 && i <= 0) { if (hasPrev) onPrevPage!(); return; }
    const t = Math.min(n - 1, Math.max(0, i + d));
    el.scrollTo({ left: t * el.clientWidth, behavior: "smooth" });
    top();
  };
  const atEnd = i >= n - 1, atStart = i <= 0;
  return (
    <>
      <div ref={ref} className={`swipe-list ${className ?? ""}`}>{children}</div>
      {mobile && (n > 1 || multi) && (
        <div className="pager-bar" role="navigation" aria-label="Navegar entre questões">
          <button aria-label={atStart && hasPrev ? "Página anterior" : "Questão anterior"} disabled={atStart && !hasPrev} onClick={() => go(-1)}><ChevronLeft /></button>
          <span className="flex flex-col items-center text-sm tabular-nums leading-tight">
            <span>Questão {offset + Math.min(i + 1, n)} de {offset + n}</span>
            {multi && <span className="text-xs text-muted-foreground">{atEnd && hasNext ? "Toque → para a próxima página" : `Página ${page! + 1} de ${totalPages}`}</span>}
          </span>
          <button aria-label={atEnd && hasNext ? "Próxima página" : "Próxima questão"} disabled={atEnd && !hasNext} onClick={() => go(1)}><ChevronRight /></button>
        </div>
      )}
    </>
  );
}
