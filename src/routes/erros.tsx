import { LoadingBlock } from "@/components/ui/skeleton";
import { PrivateBankStatus } from "@/components/PrivateBankStatus";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { SwipeList } from "@/components/SwipeList";
import { inReview, waitMs } from "@/lib/review";
import { useReviewConfig } from "@/hooks/use-review-config";
import { ReviewSettings } from "@/components/ReviewSettings";
import { isNativeShell } from "@/lib/platform";
import { useStore, type Question } from "@/lib/store";
import { fetchPublicExplanation, usePublicBank, type PublicQuestion } from "@/lib/public-bank";
import { reviewTopicIsReady, usePublicReviewTopics } from "@/lib/public-review";
import { matchesReview, reviewFilterOptions, type ReviewFilter } from "@/lib/review-ranking";
import { ReviewPriority } from "@/components/ReviewPriority";
import { PAGE_SIZE } from "@/lib/public-query";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { ChevronDown, Settings2 } from "lucide-react";
import { QuestionCard } from "@/components/QuestionCard";
import { usePublicHighlights } from "@/lib/public-highlights";
import { SaveQuestionToNotebook } from "@/components/SaveQuestionToNotebook";
import { useReviewClock } from "@/lib/dashboard-today";

type ReviewSearch = ReviewFilter & { bank?: "privado" | "publico"; ready?: boolean };

function validateReviewSearch({
  bank,
  area,
  subject,
  ready,
}: Record<string, unknown>): ReviewSearch {
  const search: ReviewSearch = {};
  if (bank === "privado" || bank === "publico") search.bank = bank;
  if (typeof area === "string") search.area = area;
  if (typeof subject === "string") search.subject = subject;
  if (ready === true || ready === "true") search.ready = true;
  return search;
}

const optionValue = (value: string | undefined) =>
  value === undefined ? "" : JSON.stringify(value);
const optionFromValue = (value: string): string | undefined =>
  value === "" ? undefined : JSON.parse(value);

export const Route = createFileRoute("/erros")({
  head: () => ({
    meta: [
      { title: "Revisão de erros — Caderno" },
      {
        name: "description",
        content: "Refaça somente as questões que você errou, filtrando por assunto.",
      },
      { property: "og:title", content: "Revisão de erros — Caderno" },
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
  const publicHighlights = usePublicHighlights(priv.session?.user.id);

  const storageKey = "caderno.review.source:" + priv.session?.user.id;
  const [bank, setBank] = useState<"privado" | "publico">(() => {
    if (search.bank) return search.bank;
    try {
      return localStorage.getItem(storageKey) === "publico" ? "publico" : "privado";
    } catch {
      return "privado";
    }
  });
  function changeBank(value: typeof bank) {
    setBank(value);
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      /* optional */
    }
    ids.clear();
    applyFilter({});
  }
  const [readyOnly, setReadyOnly] = useState(!!search.ready);
  const { notes, setNote, tags, setTags, highlights, setHighlights } = priv;
  const [page, setPage] = useState(0);
  const { cfg, ready: cfgReady } = useReviewConfig();
  const [filter, setFilter] = useState<ReviewFilter>({
    area: search.area,
    subject: search.subject,
  });
  const { area, subject } = filter;
  const now = useReviewClock();
  const publicTopics = usePublicReviewTopics(priv.session?.user.id, cfg.goal, cfgReady);
  const [queueSnapshot, setQueueSnapshot] = useState<{ key: string; ids: readonly string[] }>();
  const applyFilter = (next: ReviewFilter) => {
    setFilter(next);
    setQueueSnapshot(undefined);
    setPage(0);
  };
  // Use the lightweight, account-scoped review index for both modes.
  // Never scan the entire public catalogue through the generic listing RPC.
  // Freeze IDs for the pass so an answer does not displace subsequent pages.
  const queueKey = JSON.stringify([priv.session?.user.id, cfg.goal, cfg.gapH, bank, filter, readyOnly]);
  const queueIds =
    cfgReady && bank === "publico"
      ? (queueSnapshot?.key === queueKey
          ? queueSnapshot.ids
          : publicTopics.data
              ?.filter((row) => matchesReview(row, filter) && (!readyOnly || reviewTopicIsReady(row, cfg.gapH, now)))
              .map((row) => row.id)
              .sort())
      : undefined;
  useEffect(() => {
    if (queueIds !== undefined && queueSnapshot?.key !== queueKey)
      setQueueSnapshot({ key: queueKey, ids: queueIds });
  }, [queueIds, queueKey, queueSnapshot]);
  const pub = usePublicBank(
    {
      page,
      status: "review",
      goal: cfg.goal,
      area: area === undefined ? [] : [area],
      subject: subject === undefined ? [] : [subject],
    },
    bank === "publico" && queueIds !== undefined,
    queueIds,
    true,
  );
  const queueError = bank === "publico" && queueIds === undefined && publicTopics.isError;
  const pageError = bank === "publico" && queueIds !== undefined ? pub.error : null;
  const questions: Question[] = bank === "privado" ? priv.questions : pub.questions;
  const attempts = bank === "privado" ? priv.attempts : pub.attempts;
  const answer = (q: Question, l: string, ms = 0, resp?: string) =>
    bank === "privado"
      ? priv.answer(q, l, ms, resp)
      : void pub.answer(q as PublicQuestion, l, resp, ms).catch((e) => toast.error(e.message));

  const wrong = useMemo(
    () => questions.filter((q) => inReview(attempts[q.id], cfg.goal)),
    [questions, attempts, cfg.goal],
  );
  // Keep the snapshot so a question answered correctly here stays visible until leaving.
  const [snapshot, setSnapshot] = useState({
    goal: cfg.goal,
    gap: cfg.gapH,
    owner: priv.session?.user.id,
    ids: new Set<string>(),
  });
  if (
    snapshot.goal !== cfg.goal ||
    snapshot.gap !== cfg.gapH ||
    snapshot.owner !== priv.session?.user.id
  ) {
    setSnapshot({
      goal: cfg.goal,
      gap: cfg.gapH,
      owner: priv.session?.user.id,
      ids: new Set<string>(),
    });
  }
  const ids = snapshot.ids;
  useEffect(() => {
    setQueueSnapshot(undefined);
    setPage(0);
  }, [cfg.goal, cfg.gapH]);
  const readyPrivate = readyOnly
    ? wrong.filter((q) => cfgReady && waitMs(attempts[q.id], cfg.gapH, now) === 0)
    : wrong;
  readyPrivate.forEach((q) => ids.add(q.id));
  const all = questions.filter((q) => ids.has(q.id));
  const rankingRows =
    bank === "publico"
      ? (publicTopics.data ?? []).filter(
          (row) => !readyOnly || reviewTopicIsReady(row, cfg.gapH, now),
        )
      : readyPrivate;
  const areaOptions = reviewFilterOptions(
    bank === "publico"
      ? pub.meta.filter((m) => m.kind === "area").map((m) => m.value)
      : all.map((q) => q.area),
  );
  const subjectOptions = reviewFilterOptions(
    bank === "publico"
      ? pub.meta
          .filter((m) => m.kind === "subject" && (area === undefined || m.parent === area))
          .map((m) => m.value)
      : all.filter((q) => area === undefined || q.area === area).map((q) => q.subject),
  );
  const list = (bank === "publico" ? pub.questions : all).filter((q) => matchesReview(q, filter));
  const total =
    bank === "publico" ? pub.total : readyPrivate.filter((q) => matchesReview(q, filter)).length;
  const reviewCount =
    bank === "publico" && publicTopics.data
      ? publicTopics.data.filter(
          (q) => matchesReview(q, filter) && (!readyOnly || reviewTopicIsReady(q, cfg.gapH, now)),
        ).length
      : total;
  const loading =
    bank === "publico" &&
    ((!pub.ready && !pageError) ||
      pub.isPlaceholderData ||
      (queueIds === undefined && !queueError));
  const ownQueue =
    priv.bankStatus === "ready"
      ? priv.questions.filter((q) => inReview(priv.attempts[q.id], cfg.goal))
      : undefined;
  const waits = {
    privado: ownQueue?.map((q) => waitMs(priv.attempts[q.id], cfg.gapH, now)),
    publico: publicTopics.data?.map((q) =>
      Math.max(0, (q.cooldownStart ?? 0) + cfg.gapH * 3600000 - now),
    ),
  };
  const other = bank === "publico" ? "privado" : "publico";
  const nextWait = waits[bank]?.reduce((min, ms) => (ms > 0 ? Math.min(ms, min) : min), Infinity);
  const privateUnavailable = bank === "privado" && priv.bankStatus !== "ready";
  const filtered = area !== undefined || subject !== undefined;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  useEffect(() => {
    if (
      bank === "publico" &&
      queueIds !== undefined &&
      pub.ready &&
      !pub.isFetching &&
      !pub.isPlaceholderData &&
      page >= pages
    )
      setPage(pages - 1);
  }, [bank, queueIds, pub.ready, pub.isFetching, pub.isPlaceholderData, page, pages]);

  return (
    <div className="mx-auto min-w-0 review-catalog max-w-6xl space-y-5 sm:space-y-6">
      <header className="review-top border-b border-border pb-4">
        <div className="min-w-0">
          <h1 className="study-title">Revisão de erros</h1>
          {!privateUnavailable && (
            <p role="status" className="mt-2 text-muted-foreground">
              {queueError || pageError
                ? "Revisão temporariamente indisponível"
                : loading
                  ? "Carregando questões…"
                : `${reviewCount.toLocaleString("pt-BR")} ${reviewCount === 1 ? "questão para revisar" : "questões para revisar"}`}
            </p>
          )}
        </div>
        <div role="group" aria-label="Banco de revisão" className="review-bank-selector">
          {(["privado", "publico"] as const).map((value) => {
            const waiting = waits[value];
            const readyCount = waiting?.filter((ms) => ms === 0).length;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={bank === value}
                aria-label={value === "privado" ? "Meu Banco" : "Banco Público"}
                aria-describedby={"queue-" + value}
                className="study-toggle"
                onClick={() => {
                  if (value !== bank) {
                    changeBank(value);
                  }
                }}
              >
                <strong>{value === "privado" ? "Meu Banco" : "Banco Público"}</strong>
                <span id={"queue-" + value} className="review-bank-count">
                  {readyCount !== undefined && waiting
                    ? `${readyCount} ${readyCount === 1 ? "pronta" : "prontas"} de ${waiting.length}`
                    : "Carregando…"}
                </span>
              </button>
            );
          })}
        </div>
      </header>
      {((!!nextWait && Number.isFinite(nextWait)) ||
        (waits[bank]?.length === 0 && !!waits[other]?.length)) && (
        <div className="review-queue-notices flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {nextWait && Number.isFinite(nextWait) ? (
            <p>Próxima revisão agendada para {new Date(now + nextWait).toLocaleString("pt-BR")}</p>
          ) : null}
          {waits[bank]?.length === 0 && !!waits[other]?.length && (
            <button className="quiet-action" onClick={() => changeBank(other)}>
              Há erros no outro banco. Abrir {other === "publico" ? "Banco Público" : "Meu Banco"}
            </button>
          )}
        </div>
      )}
      {bank === "privado" && priv.bankStatus !== "ready" && (
        <PrivateBankStatus
          status={priv.bankStatus}
          className="py-4 text-sm text-muted-foreground"
        />
      )}
      {(queueError || pageError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 text-sm"
        >
          {queueError ? "Não foi possível carregar sua fila de revisão." : pageError?.message}
          <Button variant="outline" onClick={() => void (queueError ? publicTopics.refetch() : pub.retry())}>
            Tentar novamente
          </Button>
        </div>
      )}
      <div className="review-filter-row grid min-w-0" role="group" aria-label="Filtrar a revisão">
        <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
          Área
          <select
            className="field text-sm"
            value={optionValue(area)}
            onChange={(event) => applyFilter({ area: optionFromValue(event.target.value) })}
          >
            <option value="">Todas as áreas</option>
            {reviewFilterOptions(area === undefined ? areaOptions : [...areaOptions, area]).map(
              (name) => (
                <option key={name} value={optionValue(name)}>
                  {name || "Sem área"}
                </option>
              ),
            )}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
          Assunto
          <select
            className="field text-sm"
            value={optionValue(subject)}
            onChange={(event) =>
              applyFilter({ area, subject: optionFromValue(event.target.value) })
            }
          >
            <option value="">Todos os assuntos</option>
            {reviewFilterOptions(
              subject === undefined ? subjectOptions : [...subjectOptions, subject],
            ).map((name) => (
              <option key={name} value={optionValue(name)}>
                {name || "Sem assunto"}
              </option>
            ))}
          </select>
        </label>
        <label className="review-ready-toggle flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 shrink-0 accent-primary"
            checked={readyOnly}
            onChange={(event) => {
              setReadyOnly(event.target.checked);
              ids.clear();
              setQueueSnapshot(undefined);
              setPage(0);
            }}
          />
          Só prontas para revisar
        </label>
        <details className="review-config group min-w-0">
          <summary className="review-config-trigger flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm [&::-webkit-details-marker]:hidden">
            <Settings2 className="size-4" aria-hidden="true" /> Configurar revisão
            <ChevronDown className="size-4 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="review-config-content">
            <ReviewSettings />
          </div>
        </details>
        {filtered && (
          <Button
            variant="ghost"
            className="review-clear-filters min-h-11 justify-self-start underline underline-offset-4"
            onClick={() => applyFilter({})}
          >
            Limpar filtros
          </Button>
        )}
      </div>
      {!privateUnavailable &&
        (bank === "privado" || (publicTopics.data && !publicTopics.isError)) && (
          <a
            href="#review-rank-title"
            className="quiet-action ps-0 underline underline-offset-4 lg:hidden"
          >
            Ver prioridades de revisão
          </a>
        )}
      {!privateUnavailable && (
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-8">
          <section aria-labelledby="review-questions" className="min-w-0 space-y-4">
            <h2 id="review-questions" className="study-section-title">
              Questões da fila
            </h2>
            {queueError || pageError ? null : loading ? (
              <LoadingBlock kind="question" label="Carregando questões…" />
            ) : list.length === 0 ? (
              <p className="status-panel">
                {filtered
                  ? "Nenhuma questão nesses filtros."
                  : readyOnly
                    ? "Nenhuma questão pronta para revisar agora."
                    : "Nada para revisar."}{" "}
                {!filtered && !readyOnly && (
                  <Link
                    to={bank === "publico" ? "/banco-publico" : isNativeShell ? "/" : "/meu-banco"}
                    className="text-primary-text underline"
                  >
                    Resolver questões
                  </Link>
                )}
              </p>
            ) : (
              <>
                {bank === "publico" && pages > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border py-2 text-sm">
                    <Button
                      variant="outline"
                      disabled={page === 0 || pub.isFetching}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      Anterior
                    </Button>
                    <span>
                      {page + 1} / {pages}
                    </span>
                    <Button
                      variant="outline"
                      disabled={page + 1 >= pages || pub.isFetching}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Próxima
                    </Button>
                  </div>
                )}
                <SwipeList
                  className="min-w-0 space-y-5"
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
                    const a = attempts[q.id];
                    const w = waitMs(a, cfg.gapH);
                    const s = a?.streak ?? 0;
                    return (
                      <div key={bank + q.id} className="space-y-2">
                        <p className="text-sm tabular-nums text-muted-foreground">
                          Acertos: {Math.min(s, cfg.goal)}/{cfg.goal} ·{" "}
                          {s >= cfg.goal
                            ? "Concluída!"
                            : w
                              ? `Aguardando intervalo (${Math.ceil(w / 3_600_000)}h restantes para contar)`
                              : "Pronta para revisar"}
                        </p>
                        <QuestionCard
                          key={bank + q.id}
                          fresh
                          q={q}
                          explanationSource={
                            bank === "publico" && (q as PublicQuestion).explanationDeferred && priv.session?.user.id
                              ? { owner: priv.session.user.id, load: (signal) => fetchPublicExplanation(q.id, signal) }
                              : undefined
                          }
                          index={(bank === "publico" ? page * PAGE_SIZE : 0) + i + 1}
                          notebookAction={
                            <SaveQuestionToNotebook
                              bank={bank === "publico" ? "public" : "private"}
                              questionId={q.id}
                            />
                          }
                          onAnswer={(l, ms, resp) => answer(q, l, ms, resp)}
                          highlights={
                            (bank === "privado" ? highlights : publicHighlights.highlights)[q.id] ??
                            []
                          }
                          onHighlights={(list) =>
                            (bank === "privado" ? setHighlights : publicHighlights.setHighlights)(
                              q.id,
                              list,
                            )
                          }
                          {...(bank === "privado"
                            ? {
                                note: notes[q.id],
                                onNote: (t: string) => setNote(q.id, t),
                                tags: tags[q.id] ?? [],
                                onTags: (t: string[]) => setTags(q.id, t),
                              }
                            : {})}
                        />
                      </div>
                    );
                  })}
                </SwipeList>
              </>
            )}
          </section>
          <div className="min-w-0 border-t border-border pt-4 lg:border-s lg:border-t-0 lg:ps-5 lg:pt-0">
            {bank === "publico" && publicTopics.isError ? (
              <p role="status" className="text-sm text-muted-foreground">
                Ranking indisponível.{" "}
                <Button
                  variant="outline"
                  className="min-h-10"
                  onClick={() => void publicTopics.refetch()}
                >
                  Recarregar ranking
                </Button>
              </p>
            ) : bank === "publico" && !publicTopics.data ? (
              <LoadingBlock kind="table" label="Carregando ranking…" />
            ) : (
              <ReviewPriority key={bank} rows={rankingRows} value={filter} onChange={applyFilter} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
