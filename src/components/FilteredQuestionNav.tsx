import { LoadingBlock } from "@/components/ui/skeleton";
import { Check, ChevronDown, Clock, Minus, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isNativeShell } from "@/lib/platform";

export type QuestionNavEntry = { id: string; correct: boolean | undefined };

export const FILTERED_QUESTION_NAV_LIMIT = 50_000;

/** Show the complete filtered index only for a confirmed, bounded result. */
export function canShowFilteredQuestionNav(total: number, ready: boolean): boolean {
  return ready && Number.isSafeInteger(total) && total >= 0 && total < FILTERED_QUESTION_NAV_LIMIT;
}

const states = {
  unanswered: { label: "Não respondida", Icon: Minus },
  right: { label: "Acerto", Icon: Check },
  wrong: { label: "Erro", Icon: X },
  pending: { label: "Falta avaliar", Icon: Clock },
} as const;
const format = (value: number) => value.toLocaleString("pt-BR");

export function FilteredQuestionNav({
  entries,
  current,
  pending,
  loading,
  error,
  retry,
  onPick,
}: {
  entries: readonly QuestionNavEntry[];
  current: string | null;
  pending: ReadonlySet<string>;
  loading?: boolean;
  error?: boolean;
  retry?: () => void;
  onPick: (id: string, index: number) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { right, wrong } = useMemo(() => {
    let right = 0;
    let wrong = 0;
    for (const entry of entries) {
      if (entry.correct === true) right++;
      if (entry.correct === false) wrong++;
    }
    return { right, wrong };
  }, [entries]);
  const showPending = useMemo(
    () => entries.some((entry) => entry.correct === undefined && pending.has(entry.id)),
    [entries, pending],
  );
  const firstActions = useMemo(
    () =>
      ([undefined, false] as const).map((state) => ({
        state,
        index: entries.findIndex((entry) => entry.correct === state && !pending.has(entry.id)),
      })),
    [entries, pending],
  );

  return (
    <section className="bank-question-nav" aria-labelledby={id}>
      <h2 id={id} className="bank-question-nav-heading font-display text-lg font-semibold">
        Questões filtradas
      </h2>
      <button
        type="button"
        className="bank-question-nav-toggle min-h-11 w-full items-center justify-between gap-2 text-start font-display text-lg font-semibold"
        aria-expanded={open}
        aria-controls={`${id}-contents`}
        onClick={() => setOpen(!open)}
      >
        Questões filtradas
        <ChevronDown className={`size-4 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <div id={`${id}-contents`} className="bank-question-nav-contents space-y-3" data-open={open}>
        {error ? (
          <div role="alert" className="text-sm text-destructive">
            Não foi possível carregar a navegação das questões.
            {retry && (
              <button type="button" className="quiet-action underline" onClick={retry}>
                Tentar novamente
              </button>
            )}
          </div>
        ) : loading ? (
          <LoadingBlock kind="index" label="Atualizando questões filtradas…" />
        ) : entries.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            Nenhuma questão neste resultado.
          </p>
        ) : (
          <>
            <p role="status" className="text-sm tabular-nums text-muted-foreground">
              <strong className="font-semibold text-foreground">{format(right + wrong)}</strong> de{" "}
              {format(entries.length)} respondidas
            </p>
            {isNativeShell && (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const i = Number(new FormData(e.currentTarget).get("number")) - 1;
                  const entry = entries[i];
                  if (entry) onPick(entry.id, i);
                }}
              >
                <label className="text-sm">
                  Ir para questão
                  <input
                    className="field w-24"
                    name="number"
                    type="number"
                    min="1"
                    max={entries.length}
                    required
                  />
                </label>
                <button type="submit" className="quiet-action">
                  Ir
                </button>
              </form>
            )}
            {isNativeShell && (
              <div className="flex flex-wrap gap-2">
                {firstActions.map(({ state, index: idx }) => {
                  return idx < 0 ? null : (
                    <button
                      key={String(state)}
                      type="button"
                      className="quiet-action"
                      onClick={() => onPick(entries[idx]!.id, idx)}
                    >
                      {state === false ? "Primeira errada" : "Primeira sem resposta"}
                    </button>
                  );
                })}
              </div>
            )}
            <QuestionNumberGrid
              entries={entries}
              current={current}
              expanded={open}
              pending={pending}
              onPick={onPick}
            />
            {!isNativeShell && (
              <div className="bank-first-actions" role="group" aria-label="Atalhos de navegação">
                {firstActions.map(({ state, index: idx }) => {
                  return idx < 0 ? null : (
                    <button
                      key={String(state)}
                      type="button"
                      className="quiet-action bank-first-action"
                      onClick={() => onPick(entries[idx]!.id, idx)}
                    >
                      {state === false ? "Primeira errada" : "Primeira sem resposta"}
                    </button>
                  );
                })}
              </div>
            )}
            <ul className="bank-question-legend" aria-label="Legenda">
              {Object.entries(states)
                .filter(([state]) => state !== "pending" || showPending)
                .map(([state, { label, Icon }]) => (
                  <li key={state}>
                    <span data-state={state}>
                      <Icon className="size-3" aria-hidden="true" />
                    </span>
                    {label}
                  </li>
                ))}
            </ul>
            <dl className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-2 text-sm tabular-nums">
              <div className="flex gap-1.5">
                <dt className="text-muted-foreground">Acertos</dt>
                <dd className="font-semibold text-success">{format(right)}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt className="text-muted-foreground">Erros</dt>
                <dd className="font-semibold text-destructive">{format(wrong)}</dd>
              </div>
            </dl>
          </>
        )}
      </div>
    </section>
  );
}

// Keep the original grid for short results/native shell. For large web results,
// render only the visible rows (+ overscan), with a spacer preserving their
// original scroll positions and numbering. The CSS classes remain unchanged.
const VIRTUAL_THRESHOLD = 128;
const OVERSCAN_ROWS = 4;
type GridGeometry = {
  columns: number;
  template: string;
  rowHeight: number;
  gap: number;
  height: number;
};

function QuestionNumberGrid({
  entries,
  current,
  expanded,
  pending,
  onPick,
}: {
  entries: readonly QuestionNavEntry[];
  current: string | null;
  expanded: boolean;
  pending: ReadonlySet<string>;
  onPick: (id: string, index: number) => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [geometry, setGeometry] = useState<GridGeometry | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [keyboardEntry, setKeyboardEntry] = useState<string | null>(null);
  const focusRequest = useRef<number | null>(null);
  const virtual = !isNativeShell && entries.length > VIRTUAL_THRESHOLD;
  const currentIndex = useMemo(
    () => entries.findIndex((entry) => entry.id === current),
    [entries, current],
  );
  const keyboardIndex = useMemo(
    () => entries.findIndex((entry) => entry.id === keyboardEntry),
    [entries, keyboardEntry],
  );
  const rows = geometry ? Math.ceil(entries.length / geometry.columns) : 0;
  const stride = geometry ? geometry.rowHeight + geometry.gap : 1;
  const start = geometry
    ? Math.min(Math.max(0, rows - 1), Math.max(0, Math.floor(scrollTop / stride) - OVERSCAN_ROWS))
    : 0;
  const end = geometry
    ? Math.min(rows, Math.ceil((scrollTop + geometry.height) / stride) + OVERSCAN_ROWS)
    : 0;
  const windowStart = start * (geometry?.columns ?? 1);
  const windowEnd = end * (geometry?.columns ?? 1);
  const tabIndex =
    keyboardIndex >= 0
      ? keyboardIndex
      : currentIndex >= 0 &&
          (!virtual || !geometry || (currentIndex >= windowStart && currentIndex < windowEnd))
        ? currentIndex
        : virtual && geometry
          ? windowStart
          : 0;

  useLayoutEffect(() => {
    const container = grid.current;
    if (!container || !virtual) return;
    const measure = () => {
      const button = container.querySelector<HTMLButtonElement>("button[data-index]");
      if (!button || !container.clientWidth || !container.clientHeight) return;
      const css = getComputedStyle(container);
      // Resolved grid tracks are pixel sizes in browsers; hidden grids are
      // measured once opened by ResizeObserver.
      const template = css.gridTemplateColumns;
      const tracks = template
        .trim()
        .split(/\s+/)
        .filter((track) => /^\d+(?:\.\d+)?px$/.test(track));
      // The row wrapper has the previous measured height. Read the CSS minimum
      // to allow shrinking again when the viewport crosses the mobile breakpoint.
      const minHeight = parseFloat(getComputedStyle(button).minHeight);
      const rowHeight = minHeight > 0 ? minHeight : button.getBoundingClientRect().height;
      if (!tracks.length || !rowHeight) return;
      const next = {
        columns: tracks.length,
        template,
        rowHeight,
        gap: parseFloat(css.rowGap) || 0,
        height: container.clientHeight,
      };
      setGeometry((old) =>
        old &&
        Object.keys(next).every(
          (key) => old[key as keyof GridGeometry] === next[key as keyof GridGeometry],
        )
          ? old
          : next,
      );
      setScrollTop(container.scrollTop);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [virtual, expanded]);

  const reveal = useCallback(
    (index: number) => {
      const container = grid.current;
      if (!container || index < 0) return;
      if (virtual && geometry) {
        const rowTop = Math.floor(index / geometry.columns) * (geometry.rowHeight + geometry.gap);
        const rowBottom = rowTop + geometry.rowHeight;
        const visibleBottom = container.scrollTop + container.clientHeight - 8;
        if (rowTop < container.scrollTop) container.scrollTop = rowTop;
        else if (rowBottom > visibleBottom)
          container.scrollTop = rowBottom - container.clientHeight + 8;
        setScrollTop(container.scrollTop);
      } else {
        const button = container.querySelector<HTMLButtonElement>(`button[data-index="${index}"]`);
        if (!button?.getClientRects().length) return;
        const bounds = container.getBoundingClientRect();
        const item = button.getBoundingClientRect();
        if (item.top < bounds.top + 4) container.scrollTop += item.top - bounds.top - 4;
        if (item.bottom > bounds.bottom - 4) container.scrollTop += item.bottom - bounds.bottom + 4;
      }
    },
    [virtual, geometry],
  );

  useLayoutEffect(() => {
    reveal(currentIndex);
  }, [currentIndex, entries, reveal]);

  useLayoutEffect(() => {
    if (focusRequest.current === null) return;
    const button = grid.current?.querySelector<HTMLButtonElement>(
      `button[data-index="${focusRequest.current}"]`,
    );
    if (button) {
      focusRequest.current = null;
      button.focus({ preventScroll: true });
    }
  });

  const renderButton = (index: number) => {
    const { id: questionId, correct } = entries[index]!;
    const state =
      correct === true
        ? "right"
        : correct === false
          ? "wrong"
          : pending.has(questionId)
            ? "pending"
            : "unanswered";
    const { label, Icon } = states[state];
    return (
      <button
        key={questionId}
        type="button"
        className="bank-question-number"
        data-index={index}
        data-state={state}
        aria-label={`Questão ${format(index + 1)} · ${label}`}
        aria-current={current === questionId ? true : undefined}
        tabIndex={tabIndex === index ? 0 : -1}
        onFocus={() => setKeyboardEntry(questionId)}
        onClick={() => onPick(questionId, index)}
      >
        {format(index + 1)}
        <Icon className="bank-question-number-icon" aria-hidden="true" />
      </button>
    );
  };

  const visibleRows = [];
  if (virtual && geometry) {
    for (let row = start; row < end; row++) visibleRows.push(row);
    // Keep the actually focused row mounted during manual scrolling, without
    // expanding the rendered window to include intervening rows.
    const focusedRow = Math.floor(keyboardIndex / geometry.columns);
    if (focusedRow >= 0 && (focusedRow < start || focusedRow >= end)) visibleRows.push(focusedRow);
    visibleRows.sort((a, b) => a - b);
  }

  return (
    <div
      ref={grid}
      className="bank-question-grid"
      role="group"
      aria-label="Navegar para uma questão"
      onScroll={(event) => {
        if (virtual) setScrollTop(event.currentTarget.scrollTop);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setKeyboardEntry(null);
      }}
      onKeyDown={(event) => {
        const button = event.target as HTMLButtonElement;
        const index = Number(button.dataset["index"]);
        if (!Number.isInteger(index) || !button.matches("button[data-index]")) return;
        const columns =
          geometry?.columns ||
          getComputedStyle(event.currentTarget).gridTemplateColumns.split(" ").length;
        const next = {
          ArrowLeft: index - 1,
          ArrowRight: index + 1,
          ArrowUp: index - columns,
          ArrowDown: index + columns,
          Home: 0,
          End: entries.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const target = Math.max(0, Math.min(next, entries.length - 1));
        reveal(target);
        const mounted = event.currentTarget.querySelector<HTMLButtonElement>(
          `button[data-index="${target}"]`,
        );
        if (mounted) mounted.focus({ preventScroll: true });
        else {
          focusRequest.current = target;
          setKeyboardEntry(entries[target]!.id);
        }
      }}
    >
      {virtual && geometry ? (
        <div
          style={{
            gridColumn: "1 / -1",
            position: "relative",
            height: rows * stride - geometry.gap,
          }}
        >
          {visibleRows.map((row) => (
            <div
              key={row}
              style={{
                position: "absolute",
                top: row * stride,
                left: 0,
                right: 0,
                display: "grid",
                gridTemplateColumns: geometry.template,
                gap: geometry.gap,
                height: geometry.rowHeight,
              }}
            >
              {entries
                .slice(row * geometry.columns, (row + 1) * geometry.columns)
                .map((_, index) => renderButton(row * geometry.columns + index))}
            </div>
          ))}
        </div>
      ) : (
        entries
          .slice(0, virtual ? VIRTUAL_THRESHOLD : entries.length)
          .map((_, index) => renderButton(index))
      )}
    </div>
  );
}

export function useBankQuestionNavigation<T extends HTMLElement = HTMLElement>(
  scope: string,
  ready = true,
) {
  const resultsRef = useRef<T>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [target, setTarget] = useState<{ scope: string; id: string } | null>(null);
  const jump = useCallback((id: string) => setTarget({ scope, id }), [scope]);
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const setPendingEvaluation = useCallback((id: string, waiting: boolean) => {
    setPending((previous) => {
      if (previous.has(id) === waiting) return previous;
      const next = new Set(previous);
      if (waiting) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  useEffect(() => {
    const results = resultsRef.current;
    if (isNativeShell || !results || !ready) return;
    const wanted = target?.scope === scope ? target.id : null;
    let frame = 0;
    const update = () => {
      const cards = [...results.querySelectorAll<HTMLElement>("[data-bank-question]")];
      if (wanted) {
        const card = cards.find((item) => item.dataset["bankQuestion"] === wanted);
        if (!card) return;
        const group = card.closest("details.group-section");
        if (group instanceof HTMLDetailsElement) group.open = true;
        const list = card.parentElement;
        if (list && list.scrollWidth > list.clientWidth) {
          list.scrollLeft += card.getBoundingClientRect().left - list.getBoundingClientRect().left;
        }
        card.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" });
        card.focus({ preventScroll: true });
        setCurrent(wanted);
        setTarget(null);
        return;
      }
      const anchor =
        (document.querySelector(".topbar-shell")?.getBoundingClientRect().bottom ?? 0) + 24;
      const visible = cards.find((card) => {
        if (!card.getClientRects().length) return false;
        const bounds = card.getBoundingClientRect();
        const list = card.parentElement?.getBoundingClientRect();
        return (
          bounds.bottom > anchor && (!list || Math.abs(bounds.left - list.left) < bounds.width / 2)
        );
      });
      setCurrent((visible ?? cards.at(-1))?.dataset["bankQuestion"] ?? null);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    results.addEventListener("toggle", schedule, true);
    const observer = new MutationObserver(schedule);
    observer.observe(results, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      results.removeEventListener("toggle", schedule, true);
    };
  }, [scope, target, ready]);

  return {
    resultsRef,
    current: target?.scope === scope ? target.id : current,
    pending,
    setPendingEvaluation,
    jump,
  };
}
