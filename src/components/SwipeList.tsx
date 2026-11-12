import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";

/** Question list; on phones it is a one-per-screen pager with swipe and a counter bar. */
export function SwipeList({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const mobile = useIsMobile();
  const [i, setI] = useState(0);
  const [n, setN] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || !mobile) return;
    const upd = () => { setN(el.children.length); setI(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); };
    upd();
    el.addEventListener("scroll", upd, { passive: true });
    const mo = new MutationObserver(upd); mo.observe(el, { childList: true });
    return () => { el.removeEventListener("scroll", upd); mo.disconnect(); };
  }, [mobile]);
  const go = (d: number) => {
    const el = ref.current; if (!el) return;
    const t = Math.min(n - 1, Math.max(0, i + d));
    el.scrollTo({ left: t * el.clientWidth, behavior: "smooth" });
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 80), behavior: "smooth" });
  };
  return (
    <>
      <div ref={ref} className={`swipe-list ${className ?? ""}`}>{children}</div>
      {mobile && n > 1 && (
        <div className="pager-bar" role="navigation" aria-label="Navegar entre questões">
          <button aria-label="Questão anterior" disabled={i <= 0} onClick={() => go(-1)}><ChevronLeft /></button>
          <span className="text-sm tabular-nums">Questão {Math.min(i + 1, n)} de {n}</span>
          <button aria-label="Próxima questão" disabled={i >= n - 1} onClick={() => go(1)}><ChevronRight /></button>
        </div>
      )}
    </>
  );
}
