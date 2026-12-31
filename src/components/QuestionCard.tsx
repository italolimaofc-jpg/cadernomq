import { LoadingBlock } from "@/components/ui/skeleton";
import { ShareToGroupButton } from "@/components/ShareToGroupButton";
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  grade,
  isCorrect,
  MAX_MS,
  questionType,
  RESULT_LABEL,
  type Attempt,
  type Question,
  type Result,
} from "@/lib/store";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AlertTriangle, Check, Layers, Minus, Pencil, Search, Sparkles, X } from "lucide-react";
import { HighlightZone, Marked, hasSelection } from "./Highlighter";
import { TextWithTables } from "./RichText";
import { QuestionComment } from "./QuestionComment";
import { QuestionCommentContent } from "./QuestionCommentContent";
import { ReportButton } from "./ReportButton";
import { QuestionImages } from "./QuestionImages";
import { nativeFeedback } from "@/lib/native";
import { isNativeShell } from "@/lib/platform";
import { QuestionActionMenu, type ConfirmQuestionAction, type AttentionQuestionAction } from "./QuestionActionMenu";

const QuestionToCard = lazy(() =>
  import("./QuestionToCard").then(({ QuestionToCard }) => ({ default: QuestionToCard })),
);
const DeepenSheet = lazy(() =>
  import("./DeepenSheet").then(({ DeepenSheet }) => ({ default: DeepenSheet })),
);
const detailLoading = (
  <LoadingBlock kind="text" label="Carregando ferramenta…" />
);

type ExplanationSource = { owner: string; load: (signal: AbortSignal) => Promise<string | null> };

export function QuestionExplanation({
  id,
  source,
  children,
  onCancel,
}: {
  id: string;
  source: ExplanationSource;
  children: (text: string | null) => ReactNode;
  onCancel?: () => void;
}) {
  const detail = useQuery({
    queryKey: ["public-question-explanation", source.owner, id],
    queryFn: ({ signal }) => source.load(signal),
    staleTime: 60_000,
    retry: false,
  });
  if (detail.data === undefined)
    return (
      <div>
        {detail.isError ? (
          <div role="alert">
            Não foi possível carregar o comentário.{" "}
            <button
              type="button"
              className="quiet-action underline"
              onClick={() => void detail.refetch()}
            >
              Tentar novamente
            </button>
          </div>
        ) : (
          <LoadingBlock kind="text" label="Carregando comentário…" />
        )}
        {onCancel && (
          <button type="button" className="quiet-action" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    );
  return children(detail.data);
}

import { useExamMode } from "@/lib/exam-mode";
export function QuestionCard({
  q,
  index,
  attempt,
  onAnswer,
  fresh,
  note,
  onNote,
  tags,
  onTags,
  selected: checked,
  onSelect,
  onEdit,
  redo,
  remove,
  attention,
  highlights,
  onHighlights,
  reportable,
  publicMetadata,
  publicActions,
  notebookAction,
  explanationSource,
  layout = "default",
  bankNavigation,
  onPendingEvaluation,
  forceExam,
  withholdFeedback = false,
  deferDiscursive,
  pendingDiscursiveResponse,
  restrictedStudy = false,
}: {
  q: Question;
  index: number;
  attempt?: Attempt | undefined;
  onAnswer: (selected: string, ms?: number, response?: string) => void;
  fresh?: boolean;
  note?: string | undefined;
  onNote?: (t: string) => void;
  tags?: string[];
  onTags?: (t: string[]) => void;
  selected?: boolean;
  onSelect?: (v: boolean) => void;
  onEdit?: () => void;
  redo?: ConfirmQuestionAction | undefined;
  remove?: ConfirmQuestionAction | undefined;
  attention?: AttentionQuestionAction | undefined;
  highlights?: string[];
  onHighlights?: (h: string[]) => void;
  reportable?: boolean;
  forceExam?: boolean;
  withholdFeedback?: boolean;
  deferDiscursive?: ((response: string, ms?: number) => void) | undefined;
  pendingDiscursiveResponse?: string | undefined;
  restrictedStudy?: boolean;
  publicMetadata?: ReactNode;
  publicActions?: ReactNode;
  notebookAction?: ReactNode;
  explanationSource?: ExplanationSource | undefined;
  layout?: "default" | "study";
  bankNavigation?: boolean;
  onPendingEvaluation?: (id: string, pending: boolean) => void;
}) {
  const preference = useExamMode();
  const exam = forceExam ?? preference;
  const [card, setCard] = useState(false);
  const [deep, setDeep] = useState(false);
  const deepenButton = useRef<HTMLButtonElement>(null);
  const [local, setLocal] = useState<{ value: string; exam: boolean } | null>(null);
  const [examChoice, setExamChoice] = useState<string | null>(null);
  const localForMode = local?.exam === exam ? local.value : null;
  const selected = fresh || exam ? localForMode : (localForMode ?? attempt?.selected ?? null);
  useEffect(() => {
    setExamChoice(null);
  }, [exam, q.id]);
  const done = selected !== null;
  const hide = exam && !done;
  const hl = hide ? [] : (highlights ?? []);
  // Timer starts when the card first scrolls into view.
  const ref = useRef<HTMLElement>(null);
  const seenAt = useRef<number | null>(null);
  useEffect(() => {
    if (done || !ref.current) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && seenAt.current === null) seenAt.current = Date.now();
      },
      { threshold: 0.3 },
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, [done]);

  const type = questionType(q);
  const elapsed = () => {
    const ms = seenAt.current ? Math.min(Date.now() - seenAt.current, MAX_MS) : undefined;
    seenAt.current = null;
    return ms;
  };
  const resultRef = useRef<HTMLParagraphElement>(null);
  const focusResult = useRef(false);
  useEffect(() => {
    if (done && focusResult.current) {
      focusResult.current = false;
      resultRef.current?.focus();
      resultRef.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [done]);
  const submit = (sel: string, response?: string) => {
    focusResult.current =
      !!ref.current?.contains(document.activeElement) &&
      !!document.activeElement?.matches(":focus-visible");
    setLocal({ value: sel, exam });
    onAnswer(sel, elapsed(), response);
    const result = grade(q, sel).result;
    if (!withholdFeedback)
      void nativeFeedback(
        result === "acertou" ? "success" : result === "parcial" ? "warning" : "error",
      );
  };
  if (done && withholdFeedback)
    return (
      <p role="status" className="paper-card p-4">
        Questão {index} respondida. Correção ao concluir.
      </p>
    );
  const g = done ? grade(q, selected) : null;
  const studyLayout = layout === "study";
  const subject = q.subject?.trim() || q.area;
  const withExplanation = (render: (text: string | null) => ReactNode, onCancel?: () => void) =>
    explanationSource ? (
      <QuestionExplanation id={q.id} source={explanationSource} {...(onCancel && { onCancel })}>
        {render}
      </QuestionExplanation>
    ) : (
      render(q.explanation)
    );
  const headerActions = (onEdit || notebookAction || (!isNativeShell && (!restrictedStudy || redo || remove || attention || (fresh && done)))) && (
    <div className={cn("ml-auto flex", studyLayout && "shrink-0 self-start")}>
      {notebookAction}
      {isNativeShell && onEdit && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Editar questão"
          title="Editar questão"
          onClick={onEdit}
        >
          <Pencil />
        </Button>
      )}
      {!isNativeShell && (
        <QuestionActionMenu
          key={q.id}
          questionId={q.id}
          statement={q.statement}
          trigger={deepenButton}
          onEdit={onEdit}
          redo={redo}
          retry={fresh && done ? () => setLocal(null) : undefined}
          remove={remove}
          attention={attention}
          onFlashcard={card ? undefined : () => setCard(true)}
          onDeepen={() => setDeep(true)}
          reportable={reportable}
          allowTools={!restrictedStudy}
        />
      )}
    </div>
  );

  return (
    <article
      ref={ref}
      data-bank-question={bankNavigation ? q.id : undefined}
      data-question-answered={done}
      tabIndex={bankNavigation ? -1 : undefined}
      aria-label={bankNavigation ? `Questão ${index}` : undefined}
      className={cn(
        "paper-card min-w-0 p-4 sm:p-6",
        publicMetadata !== undefined && "public-question",
        studyLayout && "question-study-layout",
      )}
    >
      {hide ? (
        <header className="mb-4 font-semibold">Questão {index} · Modo prova</header>
      ) : studyLayout ? (
        <header className="question-study-header">
          <div className="question-study-heading flex min-w-0 items-start gap-2.5">
            <span className="question-study-number" aria-label={`Questão ${index}`}>
              {String(index).padStart(2, "0")}
            </span>
            <p className="question-study-subject min-w-0 flex-1 self-center">{subject}</p>
            {headerActions}
          </div>
          <div className="question-study-meta mt-2">
            {q.area && q.area !== subject && <span>{q.area}</span>}
            <span>{type}</span>
            {q.difficulty && <span>{q.difficulty}</span>}
            {publicMetadata}
            {attention?.required && <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-warning"><AlertTriangle className="size-3.5" aria-hidden="true" /> Atenção</span>}
          </div>
        </header>
      ) : (
        <header className={cn("mb-4", publicMetadata !== undefined && "question-header")}>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="mr-1 font-display text-xl tabular-nums"
              aria-label={`Questão ${index}`}
            >
              {String(index).padStart(2, "0")}
            </span>
            <span className="tag">{q.area}</span>
            {q.subject !== q.area && <span className="tag">{q.subject}</span>}
            <span className="tag">{type}</span>
            {q.difficulty && (
              <span
                className={cn(
                  "tag",
                  "diff-" +
                    q.difficulty
                      .normalize("NFD")
                      .replace(/[^a-z]/gi, "")
                      .toLowerCase(),
                )}
              >
                {q.difficulty}
              </span>
            )}
            {headerActions}
          </div>
          {publicMetadata && <div className="mt-2">{publicMetadata}</div>}
          {attention?.required && <div className="mt-2"><span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-warning"><AlertTriangle className="size-3.5" aria-hidden="true" /> Atenção</span></div>}
        </header>
      )}
      <HighlightZone key={q.id} hl={hl} onChange={hide ? undefined : onHighlights}>
        <div
          className={cn("reading whitespace-pre-line", studyLayout && "question-study-statement")}
        >
          <TextWithTables text={q.statement} hl={hl} field="s" associationColumns />
        </div>
        {q.images?.length > 0 && (
          <QuestionImages
            images={q.images}
            questionNumber={index}
            presentation={q.imagePresentation}
          />
        )}
        {type === "V/F" && (
          <VFItems q={q} hl={hl} done={done} selected={selected} onSubmit={(seq) => submit(seq)} />
        )}
        {(type === "Fechadas" || type === "Certo ou Errado") && (
          <ul className="mt-5 space-y-2">
            {q.options.map((o) => {
              const right = isCorrect(q, o.letter);
              const picked = (done ? selected : exam ? examChoice : null) === o.letter;
              const choose = () => {
                if (done || hasSelection()) return;
                if (exam) setExamChoice(o.letter);
                else submit(o.letter);
              };
              return (
                <li key={o.letter}>
                  <div
                    role="button"
                    aria-disabled={done}
                    aria-pressed={exam && !done ? picked : undefined}
                    tabIndex={done ? -1 : 0}
                    onClick={choose}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      if (event.key === "Enter" && !event.repeat) choose();
                    }}
                    onKeyUp={(event) => {
                      if (event.key === " ") choose();
                    }}
                    className={cn(
                      "option",
                      studyLayout && "question-study-option",
                      done && right && "option-right",
                      done && picked && !right && "option-wrong",
                      !done && exam && picked && "ring-2 ring-ring",
                    )}
                  >
                    <span className="option-letter">{o.letter}</span>
                    <span className="min-w-0 flex-1 select-text">
                      <Marked text={o.text} hl={hl} field={o.letter} />
                    </span>
                    {done && (right || picked) && <span className="question-choice-feedback"><AnswerIcon correct={right} label={false} /><span>{picked ? "Sua resposta · " : ""}{right ? "Correta" : "Incorreta"}</span></span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </HighlightZone>
      {exam && !done && (type === "Fechadas" || type === "Certo ou Errado") && (
        <button
          type="button"
          className="btn-primary mt-4"
          disabled={!examChoice}
          onClick={() => examChoice && submit(examChoice)}
        >
          Confirmar resposta
        </button>
      )}
      {type === "Discursivas" && (
        <Discursive
          key={String(exam) + ":" + (pendingDiscursiveResponse === undefined ? "novo" : "entregue")}
          q={q}
          done={done}
          attempt={fresh || exam ? undefined : attempt}
          onSubmit={(r, text) => submit(r, text)}
          onPendingEvaluation={onPendingEvaluation}
          exam={exam}
          pendingResponse={pendingDiscursiveResponse}
          defer={deferDiscursive ? (response) => deferDiscursive(response, elapsed()) : undefined}
        />
      )}
      {done && (
        <div
          className={cn(
            "mt-5",
            studyLayout ? "question-study-result" : "border-t border-border pt-4",
          )}
        >
          {studyLayout && (
            <p className="mb-1 text-xs font-medium text-muted-foreground">Resultado</p>
          )}
          <p
            role="status"
            ref={resultRef}
            tabIndex={-1}
            className={cn(
              "flex scroll-my-24 items-center gap-2 font-semibold focus-visible:outline-2 focus-visible:outline-ring",
              studyLayout && "flex-wrap",
              g?.result === "acertou"
                ? "text-success"
                : g?.result === "parcial"
                  ? "text-warning"
                  : "text-destructive",
            )}
          >
            {g?.result === "parcial" ? (
              <Minus aria-hidden="true" className="size-[18px] shrink-0" />
            ) : (
              <AnswerIcon correct={!!g?.correct} label={false} />
            )}
            {type === "Discursivas" && g
              ? `Autoavaliação: ${RESULT_LABEL[g.result]}`
              : type === "V/F" && g
                ? `${g.hits} de ${g.total} afirmações corretas${g.correct ? " — você acertou!" : ""}`
                : g?.correct
                  ? "Você acertou!"
                  : `Resposta correta: ${q.answer ?? "não informada"}`}
            {studyLayout &&
              g?.correct &&
              (type === "Fechadas" || type === "Certo ou Errado") &&
              q.answer && (
                <span className="text-xs font-medium text-muted-foreground">
                  Gabarito: {q.answer}
                </span>
              )}
          </p>
          {type !== "Discursivas" && (explanationSource || q.explanation?.trim()) && (
            <QuestionComment key={q.id}>
              {() =>
                withExplanation((text) =>
                  text?.trim() ? (
                    <QuestionCommentContent text={text} />
                  ) : (
                    <p>Sem comentários cadastrados.</p>
                  ),
                )
              }
            </QuestionComment>
          )}
          {isNativeShell && fresh && (
            <button
              className="mt-3 text-primary-text underline underline-offset-4"
              onClick={() => setLocal(null)}
            >
              Tentar de novo
            </button>
          )}
        </div>
      )}
      {!hide && (
        <>
          {attempt?.hist?.length ? <History h={attempt.hist} /> : null}
          {onTags && <TagEditor tags={tags ?? []} onTags={onTags} />}
          {onNote && <NoteBox note={note ?? ""} onNote={onNote} />}
          {publicActions}
          {isNativeShell && !restrictedStudy && (
            <div
              className={cn(
                "mt-4 flex flex-wrap items-center gap-1 border-t border-border pt-2",
                studyLayout && "question-study-tools",
              )}
            >
              {!card && (
                <button className="quiet-action" onClick={() => setCard(true)}>
                  <Layers className="size-[18px]" aria-hidden="true" />
                  Gerar flashcard
                </button>
              )}
              <button ref={deepenButton} className="quiet-action" onClick={() => setDeep(true)}>
                <Sparkles className="size-[18px]" aria-hidden="true" />
                Aprofundar
              </button>
              {reportable && <ReportButton questionId={q.id} />}
              <ShareToGroupButton
                kind={reportable ? "question" : "private_question"}
                id={q.id}
                title={q.statement}
              />
            </div>
          )}
          {card && (
            <div className="mt-4">
              {withExplanation(
                (explanation) => (
                  <Suspense fallback={detailLoading}>
                    <QuestionToCard
                      src={{
                        area: q.area,
                        subject: q.subject,
                        statement: q.statement,
                        options: q.options ?? [],
                        answer: q.answer ?? "",
                        explanation: explanation ?? "",
                        images: q.images,
                      }}
                      onClose={() => setCard(false)}
                    />
                  </Suspense>
                ),
                () => setCard(false),
              )}
            </div>
          )}
          {deep &&
            withExplanation(
              (explanation) => (
                <Suspense fallback={detailLoading}>
                  <DeepenSheet
                    q={{ ...q, explanation }}
                    open={deep}
                    onOpenChange={setDeep}
                    trigger={deepenButton}
                  />
                </Suspense>
              ),
              () => setDeep(false),
            )}
        </>
      )}
      {onSelect && (
        <footer className="mt-2 flex justify-end">
          <label className="grid size-11 cursor-pointer place-items-center">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              aria-label="Selecionar questão"
              checked={!!checked}
              onChange={(e) => onSelect(e.target.checked)}
            />
          </label>
        </footer>
      )}
    </article>
  );
}

function AnswerIcon({ correct, label = true }: { correct: boolean; label?: boolean }) {
  const Icon = correct ? Check : X;
  return (
    <span className={cn("relative mt-0.5 shrink-0", correct ? "text-success" : "text-destructive")}>
      <Icon className="size-[18px]" aria-hidden="true" />
      {label && <span className="sr-only">{correct ? "Correta" : "Incorreta"}</span>}
    </span>
  );
}

/** Case- and accent-insensitive key for comparing subjects. */
export const normKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export function SubjectFilter({
  subjects,
  value = "Todos",
  multi,
  onChange,
  counts,
}: {
  subjects: string[];
  value?: string;
  multi?: string[];
  onChange: (s: string) => void;
  counts?: Record<string, number>;
}) {
  const [query, setQuery] = useState("");
  const LIMIT = 6,
    MAX = 15;
  // Dedupe subjects that differ only by case/accents (keep first spelling).
  const seen = new Set<string>();
  const uniq = subjects.filter((s) => {
    const k = normKey(s);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const q = normKey(query);
  const found = q ? uniq.filter((s) => normKey(s).includes(q)) : uniq;
  const matches = found.slice(0, q ? MAX : LIMIT);
  const active = multi ?? (value === "Todos" ? [] : [value]);
  const isOn = (s: string) => active.some((a) => normKey(a) === normKey(s));
  const shown = [
    ...matches,
    ...active.filter((a) => !matches.some((m) => normKey(m) === normKey(a))),
  ];
  const extra = found.length - matches.length;
  // Soma contagens de grafias que diferem só por caixa/acento (mesma regra do dedupe).
  const countByKey = new Map<string, number>();
  if (counts)
    for (const [k, n] of Object.entries(counts))
      countByKey.set(normKey(k), (countByKey.get(normKey(k)) ?? 0) + n);
  const label = (s: string) => {
    const n = counts && s !== "Todos" ? countByKey.get(normKey(s)) : undefined;
    return n === undefined ? s : `${s} (${n.toLocaleString("pt-BR")})`;
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {["Todos", ...shown].map((s) => (
        <button
          key={s}
          onClick={() => onChange(s)}
          className={cn("chip", (s === "Todos" ? !active.length : isOn(s)) && "chip-active")}
        >
          {label(s)}
        </button>
      ))}
      {subjects.length > LIMIT && (
        <label className="flex min-h-11 max-w-full items-center gap-2 rounded-md border border-input px-3 text-sm focus-within:ring-2 focus-within:ring-ring">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            className="w-32 bg-transparent outline-none"
            aria-label="Buscar opções do filtro"
            placeholder={`Buscar (+${uniq.length - LIMIT})`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      {extra > 0 && (
        <span className="text-xs text-muted-foreground">+{extra} — refine a busca</span>
      )}
    </div>
  );
}

function NoteBox({ note, onNote }: { note: string; onNote: (t: string) => void }) {
  const noteId = useId();
  const [open, setOpen] = useState(!!note);
  const [text, setText] = useState(note);
  if (!open)
    return (
      <button className="quiet-action mt-2" onClick={() => setOpen(true)}>
        + Adicionar comentário
      </button>
    );
  return (
    <div className="mt-5">
      <label htmlFor={noteId} className="mb-1 block text-sm text-muted-foreground">
        Seu comentário
      </label>
      <textarea
        id={noteId}
        className="note-box"
        rows={3}
        value={text}
        placeholder="Anote dicas, pegadinhas, o raciocínio…"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onNote(text.trim())}
      />
    </div>
  );
}

function TagEditor({ tags, onTags }: { tags: string[]; onTags: (t: string[]) => void }) {
  const [v, setV] = useState("");
  const add = () => {
    const t = v.trim();
    if (t && !tags.includes(t)) onTags([...tags, t]);
    setV("");
  };
  return (
    <div className="mt-5 flex flex-wrap items-center gap-2">
      {tags.map((t) => (
        <span key={t} className="user-tag">
          #{t}
          <button
            aria-label={`Remover etiqueta ${t}`}
            onClick={() => onTags(tags.filter((x) => x !== t))}
          >
            ×
          </button>
        </span>
      ))}
      <input
        className="tag-input"
        value={v}
        aria-label="Adicionar etiqueta"
        placeholder="+ etiqueta"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
        onBlur={add}
      />
    </div>
  );
}

function VFItems({
  q,
  hl,
  done,
  selected,
  onSubmit,
}: {
  q: Question;
  hl: string[];
  done: boolean;
  selected: string | null;
  onSubmit: (seq: string) => void;
}) {
  const [seq, setSeq] = useState<string[]>(q.options.map(() => ""));
  const answer = (q.answer ?? "").toUpperCase();
  const shown = done ? [...(selected ?? "")] : seq;
  return (
    <div className="mt-5 space-y-2">
      {q.options.map((o, i) => {
        const right = answer[i];
        return (
          <div
            key={o.letter}
            className={cn(
              "option vf-options cursor-default",
              done && (shown[i] === right ? "option-right" : "option-wrong"),
            )}
          >
            <span className="option-letter">{o.letter}</span>
            <span className="min-w-0 flex-1 select-text">
              <Marked text={o.text} hl={hl} field={o.letter} />
            </span>
            <span className="vf-controls flex shrink-0 flex-wrap items-center gap-1">
              {["V", "F"].map((v) => (
                <button
                  key={v}
                  type="button"
                  disabled={done}
                  aria-pressed={shown[i] === v}
                  aria-label={`Afirmação ${o.letter}: ${v === "V" ? "Verdadeira" : "Falsa"}`}
                  className={cn("chip min-w-11 px-2 py-0.5", shown[i] === v && "chip-active")}
                  onClick={() => {
                    if (!hasSelection()) setSeq(seq.map((x, j) => (j === i ? v : x)));
                  }}
                >
                  {v}
                </button>
              ))}
              {done && <AnswerIcon correct={shown[i] === right} />}
              {done && shown[i] !== right && (
                <span className="ml-1 text-xs text-muted-foreground">Gabarito: {right}</span>
              )}
            </span>
          </div>
        );
      })}
      {!done && (
        <button
          type="button"
          className="btn-primary"
          disabled={seq.some((x) => !x)}
          onClick={() => onSubmit(seq.join(""))}
        >
          Confirmar respostas
        </button>
      )}
    </div>
  );
}

function Discursive({
  q,
  done,
  attempt,
  onSubmit,
  onPendingEvaluation,
  exam = false,
  pendingResponse,
  defer,
}: {
  q: Question;
  done: boolean;
  attempt?: Attempt | undefined;
  exam?: boolean;
  pendingResponse?: string | undefined;
  defer?: ((response: string) => void) | undefined;
  onSubmit: (r: Result, text: string) => void;
  onPendingEvaluation?: ((id: string, pending: boolean) => void) | undefined;
}) {
  const [text, setText] = useState(pendingResponse ?? attempt?.response ?? "");
  const [revealed, setRevealed] = useState(pendingResponse !== undefined);
  const show = revealed || done;
  useEffect(() => {
    if (!revealed || done || !onPendingEvaluation) return;
    onPendingEvaluation(q.id, true);
    return () => onPendingEvaluation(q.id, false);
  }, [done, onPendingEvaluation, q.id, revealed]);
  return (
    <div className="mt-5 space-y-3">
      <label className="block text-sm text-muted-foreground">
        Sua resposta
        <textarea
          className="note-box mt-1 block"
          rows={5}
          placeholder="Escreva sua resposta…"
          value={text}
          disabled={done || (exam && revealed) || pendingResponse !== undefined}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {!show && (
        <button
          type="button"
          className="btn-primary"
          disabled={!text.trim()}
          onClick={() => {
            if (defer) defer(text.trim());
            else setRevealed(true);
          }}
        >
          {defer
            ? "Confirmar resposta"
            : exam
              ? "Confirmar resposta e ver modelo"
              : "Ver resposta modelo"}
        </button>
      )}
      {show && (
        <div className="rounded border border-border bg-muted/40 p-3 text-sm">
          <p className="mb-1 text-xs uppercase tracking-widest text-muted-foreground">
            Resposta modelo
          </p>
          {q.explanation?.trim() ? (
            <QuestionCommentContent text={q.explanation} embedded />
          ) : (
            <p>Sem resposta modelo cadastrada.</p>
          )}
        </div>
      )}
      {show && !done && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Como foi?</span>
          {(["acertou", "parcial", "errou"] as Result[]).map((r) => (
            <button key={r} type="button" className="chip" onClick={() => onSubmit(r, text.trim())}>
              {RESULT_LABEL[r]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function History({ h }: { h: NonNullable<Attempt["hist"]> }) {
  const [open, setOpen] = useState(false);
  const ok = h.filter((x) => x.c).length;
  return (
    <div className="mt-4 text-sm">
      <button className="quiet-action" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Histórico: {h.length} {h.length === 1 ? "tentativa" : "tentativas"} · {ok}✓ ·{" "}
        {h.length - ok}✗ {open ? "▲" : "▼"}
      </button>
      {open && (
        <ul className="mt-2 space-y-1 border-l border-border pl-3">
          {[...h].reverse().map((x, i) => (
            <li key={i} className={x.c ? "text-success" : "text-destructive"}>
              {x.c ? "✓ Acertou" : "✗ Errou"} ·{" "}
              {new Date(x.at).toLocaleString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                year: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
              })}
              {x.s && x.s.length <= 3 ? ` · alt. ${x.s}` : ""}
              {x.ms ? ` · ${Math.round(x.ms / 1000)}s` : ""}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
