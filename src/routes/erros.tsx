import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { SwipeList } from "@/components/SwipeList";
import { DEFAULT_CFG, getReviewCfg, inReview, setReviewCfg, waitMs, type ReviewCfg } from "@/lib/review";
import { useStore, type Question } from "@/lib/store";
import { usePublicBank, type PublicQuestion } from "@/lib/public-bank";
import { reviewTopicIsReady, usePublicReviewTopics } from "@/lib/public-review";
import { matchesReview, reviewFilterOptions, type ReviewFilter } from "@/lib/review-ranking";
import { ReviewPriority } from "@/components/ReviewPriority";
import { PAGE_SIZE } from "@/lib/public-query";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { QuestionCard } from "@/components/QuestionCard";
import { useReviewClock } from "@/lib/dashboard-today";

type ReviewSearch = ReviewFilter & { bank?: "privado" | "publico"; ready?: boolean };

function validateReviewSearch({ bank, area, subject, ready }: Record<string, unknown>): ReviewSearch {
  const search: ReviewSearch = {};
  if (bank === "privado" || bank === "publico") search.bank = bank;
  if (typeof area === "string") search.area = area;
  if (typeof subject === "string") search.subject = subject;
  if (ready === true || ready === "true") search.ready = true;
  return search;
}

const optionValue = (value: string | undefined) => value === undefined ? "" : JSON.stringify(value);
const optionFromValue = (value: string): string | undefined => value === "" ? undefined : JSON.parse(value);

export const Route = createFileRoute("/erros")({
  head: () => ({
    meta: [
      { title: "Revisão de erros — Caderno de Questões" },
      { name: "description", content: "Refaça somente as questões que você errou, filtrando por assunto." },
      { property: "og:title", content: "Revisão de erros — Caderno de Questões" },
      { property: "og:description", content: "Refaça as questões que você errou." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: validateReviewSearch,
  component: ErrosRoute,
});

function ErrosRoute() {
  const search = Route.useSearch();
  return <Erros key={JSON.stringify(search)} search={search} />;
}

export function Erros({ search = {} }: { search?: ReviewSearch }) {
  const priv = useStore();

  const [bank, setBank] = useState<"privado" | "publico">(search.bank ?? "privado");
  const [readyOnly, setReadyOnly] = useState(!!search.ready);
  const { notes, setNote, tags, setTags, highlights, setHighlights } = priv;
  const [page, setPage] = useState(0);
  const [cfg, setCfg] = useState<ReviewCfg>(DEFAULT_CFG);
  const [cfgReady, setCfgReady] = useState(false);
  const [filter, setFilter] = useState<ReviewFilter>({ area: search.area, subject: search.subject });
  const { area, subject } = filter;
  const now = useReviewClock();
  const publicTopics = usePublicReviewTopics(priv.session?.user.id, cfg.goal, bank === "publico");
  const [readySnapshot, setReadySnapshot] = useState<readonly string[]>();
  const applyFilter = (next: ReviewFilter) => { setFilter(next); setReadySnapshot(undefined); setPage(0); };
  // Freeze the ready queue during a practice pass, so saving an answer doesn't
  // remove the card before its feedback is read or move the following page.
  const readyIds = cfgReady && bank === "publico" && readyOnly
    ? readySnapshot ?? publicTopics.data?.filter((row) => matchesReview(row, filter) && reviewTopicIsReady(row, cfg.gapH, now)).map((row) => row.id).sort()
    : undefined;
  useEffect(() => {
    if (readyIds && readySnapshot === undefined) setReadySnapshot(readyIds);
  }, [readyIds, readySnapshot]);
  const pub = usePublicBank({
    page, status: "review", goal: cfg.goal,
    area: area === undefined ? [] : [area],
    subject: subject === undefined ? [] : [subject],
  }, bank === "publico" && (!readyOnly || readyIds !== undefined), ...(readyIds === undefined ? [] : [readyIds] as const));
  const questions: Question[] = bank === "privado" ? priv.questions : pub.questions;
  const attempts = bank === "privado" ? priv.attempts : pub.attempts;
  const answer = (q: Question, l: string, ms = 0, resp?: string) => (bank === "privado" ? priv.answer(q, l, ms, resp) : void pub.answer(q as PublicQuestion, l, resp, ms).catch(e => toast.error(e.message)));
  useEffect(() => { setCfg(getReviewCfg()); setCfgReady(true); }, []);
  const upd = (c: ReviewCfg) => { setCfg(c); setReviewCfg(c); ids.clear(); setReadySnapshot(undefined); setPage(0); };
  const wrong = useMemo(() => questions.filter((q) => inReview(attempts[q.id], cfg.goal)), [questions, attempts, cfg.goal]);
  // Keep the snapshot so a question answered correctly here stays visible until leaving.
  const [ids] = useState<Set<string>>(() => new Set());
  const readyPrivate = readyOnly
    ? wrong.filter((q) => cfgReady && waitMs(attempts[q.id], cfg.gapH, now) === 0)
    : wrong;
  readyPrivate.forEach((q) => ids.add(q.id));
  const all = questions.filter((q) => ids.has(q.id));
  const rankingRows = bank === "publico"
    ? (publicTopics.data ?? []).filter((row) => !readyOnly || reviewTopicIsReady(row, cfg.gapH, now))
    : readyPrivate;
  const areaOptions = reviewFilterOptions(bank === "publico"
    ? pub.meta.filter((m) => m.kind === "area").map((m) => m.value)
    : all.map((q) => q.area));
  const subjectOptions = reviewFilterOptions(bank === "publico"
    ? pub.meta.filter((m) => m.kind === "subject" && (area === undefined || m.parent === area)).map((m) => m.value)
    : all.filter((q) => area === undefined || q.area === area).map((q) => q.subject));
  const list = (bank === "publico" ? pub.questions : all).filter((q) => matchesReview(q, filter));
  const total = bank === "publico" ? pub.total : readyPrivate.filter((q) => matchesReview(q, filter)).length;
  const reviewCount = bank === "publico" && publicTopics.data
    ? publicTopics.data.filter((q) => matchesReview(q, filter) && (!readyOnly || reviewTopicIsReady(q, cfg.gapH, now))).length
    : total;
  const loading = bank === "publico" && ((!pub.ready && !pub.error) || pub.isPlaceholderData || (readyOnly && !readyIds && !publicTopics.isError));
  const filtered = area !== undefined || subject !== undefined;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  useEffect(() => { if (bank === 'publico' && pub.ready && !pub.isFetching && !pub.isPlaceholderData && page >= pages) setPage(pages - 1); }, [bank, pub.ready, pub.isFetching, pub.isPlaceholderData, page, pages]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Revisão de erros</h1>
        <p className="mt-2 text-muted-foreground">
          {loading ? "Carregando questões. " : `${reviewCount} ${reviewCount === 1 ? "questão para revisar" : "questões para revisar"}. `}Cada questão sai da fila após {cfg.goal} {cfg.goal === 1 ? "acerto" : "acertos"}{cfg.gapH ? `, com ${cfg.gapH}h entre eles` : ""}.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">Acertos para sair
          <select className="rounded border border-border bg-card px-2 py-1" value={cfg.goal} onChange={(e) => upd({ ...cfg, goal: +e.target.value })}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}x</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">Intervalo mínimo
          <select className="rounded border border-border bg-card px-2 py-1" value={cfg.gapH} onChange={(e) => upd({ ...cfg, gapH: +e.target.value })}>
            {[0, 4, 12, 24, 48, 72].map((n) => <option key={n} value={n}>{n ? `${n} horas` : "Sem intervalo"}</option>)}
          </select>
        </label>
      </div>
      <div className="flex gap-2">
        {(["privado", "publico"] as const).map((b) => <button key={b} aria-pressed={bank === b} className={cn("chip min-h-10", bank === b && "chip-active")} onClick={() => { if (b !== bank) { setBank(b); ids.clear(); applyFilter({}); } }}>{b === "privado" ? "Meu Banco" : "Banco Público"}</button>)}
      </div>
      {pub.error && bank === 'publico' && <div role="alert">{pub.error.message}<Button variant="outline" onClick={() => void pub.retry()}>Tentar novamente</Button></div>}
      <div className="paper-card grid min-w-0 gap-3 p-4 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-sm">
          Área
          <select className="field min-h-10 w-full min-w-0" value={optionValue(area)}
            onChange={(event) => applyFilter({ area: optionFromValue(event.target.value) })}>
            <option value="">Todas as áreas</option>
            {reviewFilterOptions(area === undefined ? areaOptions : [...areaOptions, area]).map((name) =>
              <option key={name} value={optionValue(name)}>{name || "Sem área"}</option>,
            )}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm">
          Assunto
          <select className="field min-h-10 w-full min-w-0" value={optionValue(subject)}
            onChange={(event) => applyFilter({ area, subject: optionFromValue(event.target.value) })}>
            <option value="">Todos os assuntos</option>
            {reviewFilterOptions(subject === undefined ? subjectOptions : [...subjectOptions, subject]).map((name) =>
              <option key={name} value={optionValue(name)}>{name || "Sem assunto"}</option>,
            )}
          </select>
        </label>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" checked={readyOnly} onChange={(event) => {
            setReadyOnly(event.target.checked); ids.clear(); setReadySnapshot(undefined); setPage(0);
          }} />
          Só prontas para revisar
        </label>
        {filtered && <Button variant="ghost" className="min-h-10 justify-self-start" onClick={() => applyFilter({})}>Limpar filtros</Button>}
      </div>
      {bank === "publico" && publicTopics.isError ? (
        <p role="status" className="text-sm text-muted-foreground">
          Ranking indisponível.{" "}
          <Button variant="outline" className="min-h-10" onClick={() => void publicTopics.refetch()}>Recarregar ranking</Button>
        </p>
      ) : bank === "publico" && !publicTopics.data ? (
        <p role="status" className="text-sm text-muted-foreground">Carregando ranking…</p>
      ) : <ReviewPriority key={bank} rows={rankingRows} value={filter} onChange={applyFilter} />}
      {loading ? <p role="status">Carregando questões…</p> : list.length === 0 ? (
        <p className="status-panel">
          {filtered ? "Nenhuma questão nesses filtros." : readyOnly ? "Nenhuma questão pronta para revisar agora." : "Nada para revisar."}{" "}
          {!filtered && !readyOnly && <Link to={bank === "publico" ? "/banco-publico" : "/"} className="text-primary-text underline">
            Resolver questões
          </Link>}
        </p>
      ) : (
        <>
          {bank === 'publico' && pages > 1 && <div className="flex items-center justify-center gap-3"><Button variant="outline" disabled={page === 0 || pub.isFetching} onClick={() => setPage(p => p - 1)}>Anterior</Button><span>{page + 1} / {pages}</span><Button variant="outline" disabled={page + 1 >= pages || pub.isFetching} onClick={() => setPage(p => p + 1)}>Próxima</Button></div>}
          <SwipeList
            className="mx-auto max-w-3xl space-y-6"
            resetKey={JSON.stringify([bank, page, area, subject, readyOnly])}
            {...(bank === "publico"
              ? {
                  page,
                  totalPages: pages,
                  grandTotal: total,
                  offset: page * PAGE_SIZE,
                  onNextPage: () => setPage((p) => Math.min(p + 1, pages - 1)),
                  onPrevPage: () => setPage((p) => Math.max(0, p - 1)),
                }
              : {})}
          >
            {list.map((q, i) => {
              const a = attempts[q.id]; const w = waitMs(a, cfg.gapH); const s = a?.streak ?? 0;
              return <div key={bank + q.id} className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Acertos: {Math.min(s, cfg.goal)}/{cfg.goal} · {s >= cfg.goal ? "Concluída!" : w ? `Aguardando intervalo (${Math.ceil(w / 3_600_000)}h restantes para contar)` : "Pronta para revisar"}
              </p>
              <QuestionCard key={bank + q.id} fresh q={q} index={(bank === "publico" ? page * PAGE_SIZE : 0) + i + 1} onAnswer={(l, ms, resp) => answer(q, l, ms, resp)} {...(bank === "privado" ? { note: notes[q.id], onNote: (t: string) => setNote(q.id, t), tags: tags[q.id] ?? [], onTags: (t: string[]) => setTags(q.id, t), highlights: highlights[q.id] ?? [], onHighlights: (h: string[]) => setHighlights(q.id, h) } : {})} />
              </div>;
            })}
          </SwipeList>
        </>
      )}
    </div>
  );
}
