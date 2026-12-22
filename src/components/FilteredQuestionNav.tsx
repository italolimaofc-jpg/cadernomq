import { Check, ChevronDown, Clock, Minus, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { isNativeShell } from "@/lib/platform";

export type QuestionNavEntry = { id: string; correct: boolean | undefined };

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
  const [keyboardEntry, setKeyboardEntry] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const currentButton = useRef<HTMLButtonElement>(null);
  const { right, wrong } = useMemo(() => {
    let right = 0;
    let wrong = 0;
    for (const entry of entries) {
      if (entry.correct === true) right++;
      if (entry.correct === false) wrong++;
    }
    return { right, wrong };
  }, [entries]);
  const showPending = entries.some((entry) => entry.correct === undefined && pending.has(entry.id));
  const tabEntry = entries.some((entry) => entry.id === (keyboardEntry ?? current))
    ? (keyboardEntry ?? current)
    : entries[0]?.id;

  useEffect(() => {
    const container = grid.current;
    const button = currentButton.current;
    if (!container || !button || !button.getClientRects().length) return;
    const bounds = container.getBoundingClientRect();
    const item = button.getBoundingClientRect();
    if (item.top < bounds.top + 4) container.scrollTop += item.top - bounds.top - 4;
    if (item.bottom > bounds.bottom - 4) container.scrollTop += item.bottom - bounds.bottom + 4;
  }, [current, entries, loading, error, open]);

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
          <p role="status" className="text-sm text-muted-foreground">
            Atualizando questões filtradas…
          </p>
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
                {([undefined, false] as const).map((state) => {
                  const idx = entries.findIndex(
                    (entry) => entry.correct === state && !pending.has(entry.id),
                  );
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
            <div
              ref={grid}
              className="bank-question-grid"
              role="group"
              aria-label="Navegar para uma questão"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setKeyboardEntry(null);
              }}
              onKeyDown={(event) => {
                const buttons = [...event.currentTarget.querySelectorAll("button")];
                const index = buttons.indexOf(event.target as HTMLButtonElement);
                if (index === -1) return;
                const columns = getComputedStyle(event.currentTarget).gridTemplateColumns.split(
                  " ",
                ).length;
                const next = {
                  ArrowLeft: index - 1,
                  ArrowRight: index + 1,
                  ArrowUp: index - columns,
                  ArrowDown: index + columns,
                  Home: 0,
                  End: buttons.length - 1,
                }[event.key];
                if (next === undefined) return;
                event.preventDefault();
                buttons[Math.max(0, Math.min(next, buttons.length - 1))]?.focus();
              }}
            >
              {entries.map(({ id: questionId, correct }, index) => {
                const state =
                  correct === true
                    ? "right"
                    : correct === false
                      ? "wrong"
                      : pending.has(questionId)
                        ? "pending"
                        : "unanswered";
                const { label, Icon } = states[state];
                const active = current === questionId;
                return (
                  <button
                    key={questionId}
                    ref={active ? currentButton : undefined}
                    type="button"
                    className="bank-question-number"
                    data-state={state}
                    aria-label={`Questão ${format(index + 1)} · ${label}`}
                    aria-current={active ? true : undefined}
                    tabIndex={tabEntry === questionId ? 0 : -1}
                    onFocus={() => setKeyboardEntry(questionId)}
                    onClick={() => onPick(questionId, index)}
                  >
                    {format(index + 1)}
                    <Icon className="bank-question-number-icon" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            {!isNativeShell && (
              <div className="bank-first-actions" role="group" aria-label="Atalhos de navegação">
                {([undefined, false] as const).map((state) => {
                  const idx = entries.findIndex(
                    (entry) => entry.correct === state && !pending.has(entry.id),
                  );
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
