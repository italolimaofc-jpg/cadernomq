import { isNativeShell } from "@/lib/platform";
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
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
  onLoadMore?: (() => void) | undefined;
  /** Number of questions before this list (for absolute numbering). */
  offset?: number;
  grandTotal?: number;
};

/** Question list; on phones it is a one-per-screen pager with swipe and a counter bar. */
export function SwipeList({
  className,
  children,
  resetKey,
  page,
  totalPages,
  onNextPage,
  onPrevPage,
  onLoadMore,
  offset = 0,
  grandTotal,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const mobile = useIsMobile();
  const [i, setI] = useState(0);
  const [n, setN] = useState(0);
  const previousPage = useRef(page);
  const pendingAdvance = useRef<number | null>(null);
  const edgeTouch = useRef<{ x: number; y: number } | null>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!mobile) return;
    const update = () => {
      const anchor =
        (document.querySelector(".topbar-shell")?.getBoundingClientRect().bottom ?? 0) + 24;
      const nav = document.querySelector(".bottom-nav");
      const pagerHeight = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--pager-h"),
      );
      const readingBottom = (nav?.getBoundingClientRect().top || window.innerHeight) - pagerHeight;
      const lists = [...document.querySelectorAll<HTMLElement>(".swipe-list")].filter(
        (el) => el.getClientRects().length > 0 && el.children.length > 0,
      );
      const owner =
        lists.find((el) => {
          const r = el.getBoundingClientRect();
          return r.top <= anchor && r.bottom > anchor;
        }) ??
        lists
          .filter((el) => {
            const bounds = el.getBoundingClientRect();
            return bounds.bottom > anchor && (isNativeShell || bounds.top < readingBottom);
          })
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
      setActive(owner === ref.current);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    document.addEventListener("toggle", update, true);
    const observer = new MutationObserver(update);
    if (ref.current) observer.observe(ref.current, { childList: true });
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("toggle", update, true);
      observer.disconnect();
    };
  }, [mobile, resetKey]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !mobile) return;
    const upd = () => {
      setN(el.children.length);
      const advance = pendingAdvance.current;
      if (advance !== null && el.children[advance]) {
        pendingAdvance.current = null;
        const target = el.children[advance]!;
        el.scrollTo({
          left:
            target.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft,
          behavior: "instant" as ScrollBehavior,
        });
      }
      const positions = [...el.children].map(
        (child) =>
          child.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft,
      );
      let nearest = 0;
      positions.forEach((left, index) => {
        if (Math.abs(left - el.scrollLeft) < Math.abs((positions[nearest] ?? 0) - el.scrollLeft))
          nearest = index;
      });
      setI(nearest);
    };
    upd();
    el.addEventListener("scroll", upd, { passive: true });
    const mo = new MutationObserver(upd);
    mo.observe(el, { childList: true });
    return () => {
      el.removeEventListener("scroll", upd);
      mo.disconnect();
    };
  }, [mobile]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !mobile) return;
    pendingAdvance.current = null;
    const backwards =
      page !== undefined && previousPage.current !== undefined && page < previousPage.current;
    previousPage.current = page;
    const index = backwards ? Math.max(0, el.children.length - 1) : 0;
    const child = el.children[index];
    const left = child
      ? child.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft
      : 0;
    el.scrollTo({ left, behavior: "instant" as ScrollBehavior });
    setI(index);
  }, [resetKey, mobile, page]);
  const top = () => {
    const el = ref.current;
    if (!el) return;
    const headerBottom =
      document.querySelector(".topbar-shell")?.getBoundingClientRect().bottom ?? 0;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - headerBottom - 12),
      behavior: reducedMotion ? "instant" : "smooth",
    });
  };
  const multi = (totalPages ?? 1) > 1 && page !== undefined;
  const hasNext =
    multi &&
    page !== undefined &&
    totalPages !== undefined &&
    page < totalPages - 1 &&
    !!onNextPage;
  const hasPrev = multi && page !== undefined && page > 0 && !!onPrevPage;
  const go = (d: number) => {
    const el = ref.current;
    if (!el) return;
    if (d > 0 && i >= n - 1) {
      if (hasNext) onNextPage?.();
      else if (onLoadMore) {
        pendingAdvance.current = n;
        onLoadMore();
      }
      return;
    }
    if (d < 0 && i <= 0) {
      if (hasPrev) onPrevPage?.();
      return;
    }
    const t = Math.min(n - 1, Math.max(0, i + d));
    const child = el.children[t];
    if (!child) return;
    el.scrollTo({
      left: child.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
    top();
  };
  const atEnd = i >= n - 1,
    atStart = i <= 0;
  const startTouch = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    edgeTouch.current =
      mobile && atEnd && onLoadMore && event.touches.length === 1 && touch
        ? { x: touch.clientX, y: touch.clientY }
        : null;
  };
  const endTouch = (event: TouchEvent<HTMLDivElement>) => {
    const start = edgeTouch.current;
    edgeTouch.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || !atEnd || window.getSelection()?.toString().trim()) return;
    const distance = start.x - touch.clientX;
    if (distance > 48 && distance > 1.5 * Math.abs(touch.clientY - start.y)) go(1);
  };
  return (
    <>
      <div
        ref={ref}
        onTouchStart={onLoadMore ? startTouch : undefined}
        onTouchEnd={onLoadMore ? endTouch : undefined}
        onTouchCancel={() => {
          edgeTouch.current = null;
        }}
        className={`swipe-list ${mobile && n > 0 ? "has-pager" : ""} ${className ?? ""}`}
      >
        {children}
      </div>
      {mobile &&
        active &&
        n > 0 &&
        createPortal(
          <nav className="pager-bar" aria-label="Navegar entre questões">
            <Button
              variant="ghost"
              size="icon"
              title="Questão anterior"
              aria-label={atStart && hasPrev ? "Página anterior" : "Questão anterior"}
              disabled={atStart && !hasPrev}
              onClick={() => go(-1)}
            >
              <ChevronLeft />
            </Button>
            <span className="flex flex-col items-center text-sm tabular-nums leading-tight">
              <span>
                Questão {offset + Math.min(i + 1, n)} de {grandTotal ?? offset + n}
              </span>
              {multi && (
                <span className="text-xs text-muted-foreground">{`Página ${(page ?? 0) + 1} de ${totalPages}`}</span>
              )}
            </span>
            <Button
              variant="ghost"
              size="icon"
              title="Próxima questão"
              aria-label={atEnd && hasNext ? "Próxima página" : "Próxima questão"}
              disabled={atEnd && !hasNext && !onLoadMore}
              onClick={() => go(1)}
            >
              <ChevronRight />
            </Button>
          </nav>,
          document.body,
        )}
    </>
  );
}
