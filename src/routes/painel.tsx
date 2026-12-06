import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChartNoAxesCombined, Layers3 } from "lucide-react";
import { useStore, type Question, type Attempt } from "@/lib/store";
import { usePublicBank, usePublicStats } from "@/lib/public-bank";
import { PAGE_SIZE } from "@/lib/public-query";
import { usePublicReviewTopics } from "@/lib/public-review";
import { DEFAULT_CFG, getReviewCfg, inReview } from "@/lib/review";
import { buildPerformance, privatePerformanceEvents, type DashboardPeriod } from "@/lib/dashboard-performance";
import { useDashboardPublicEvents } from "@/lib/use-dashboard-public-events";
import { cn } from "@/lib/utils";
import { PainelHome } from "@/components/PainelHome";
import { PainelFlashcards } from "@/components/PainelFlashcards";
import { DashboardToday } from "@/components/DashboardToday";
import { DashboardPerformanceView, DashboardPriorities, type DashboardBank } from "@/components/DashboardPerformance";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/painel")({
  head: () => ({
    meta: [
      { title: "Painel de desempenho — Caderno de Questões" },
      { name: "description", content: "Veja seus acertos e erros por assunto, área ou etiqueta." },
      { property: "og:title", content: "Painel de desempenho — Caderno de Questões" },
      { property: "og:description", content: "Acertos e erros por assunto e etiqueta." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Painel,
});

type Row = { name: string; total: number; right: number; wrong: number; ms: number };

export function buildStats(
  questions: Question[],
  attempts: Record<string, Attempt>,
  keyOf: (q: Question) => string[],
): Row[] {
  const m = new Map<string, Row>();
  for (const q of questions) {
    for (const k of keyOf(q)) {
      const r = m.get(k) ?? { name: k, total: 0, right: 0, wrong: 0, ms: 0 };
      r.total++;
      const a = attempts[q.id];
      if (a) {
        a.correct ? r.right++ : r.wrong++;
        r.ms += a.ms ?? 0;
      }
      m.set(k, r);
    }
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

const periods: { days: DashboardPeriod; label: string }[] = [
  { days: 7, label: "7 dias" }, { days: 30, label: "30 dias" },
  { days: 90, label: "90 dias" }, { days: 0, label: "Tudo" },
];

function Painel() {
  const priv = useStore();
  const uid = priv.session?.user.id;
  const [bank, setBank] = useState<DashboardBank>("privado");
  const [period, setPeriod] = useState<DashboardPeriod>(30);
  const [goal, setGoal] = useState(DEFAULT_CFG.goal);
  const [tools, setTools] = useState<"metas" | "cards" | null>(null);
  useEffect(() => { setGoal(getReviewCfg().goal); }, []);

  const isPublic = bank === "publico";
  const pubEvents = useDashboardPublicEvents(uid, isPublic);
  const pubQueue = usePublicReviewTopics(uid, goal, isPublic);

  const privateEvents = useMemo(() => privatePerformanceEvents(priv.questions, priv.attempts), [priv.questions, priv.attempts]);
  const stats = useMemo(() => buildPerformance(isPublic ? pubEvents.data ?? [] : privateEvents, period),
    [isPublic, pubEvents.data, privateEvents, period]);
  const tagRows = useMemo(() => isPublic ? undefined : buildPerformance(
    privateEvents.flatMap(e => {
      const tags = priv.tags[e.questionId];
      return [...new Set(tags?.length ? tags : ["Sem etiqueta"])].map(tag => ({
        ...e, area: tag === "Sem etiqueta" ? tag : `#${tag}`,
      }));
    }), period,
  ).areas, [isPublic, privateEvents, priv.tags, period]);
  const privateQueue = useMemo(() => priv.questions.filter(q => inReview(priv.attempts[q.id], goal)),
    [priv.questions, priv.attempts, goal]);
  const pendingState = isPublic && pubQueue.isError ? "error" : isPublic && !pubQueue.data ? "loading" : "ready";
  const statsState = isPublic && pubEvents.isError ? "error" : isPublic && !pubEvents.data ? "loading" : "ready";

  return (
    <div className="mx-auto min-w-0 max-w-6xl space-y-7 pb-5 sm:space-y-9">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
        <div className="min-w-0">
          <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-primary-text">Rotina de estudo</p>
          <h1 className="page-title">Painel</h1>
          <p className="mt-1 text-sm text-muted-foreground">Escolha o próximo passo e acompanhe seu desempenho.</p>
        </div>
        <div role="group" aria-label="Banco do painel" className="flex flex-wrap gap-2">
          {(["privado", "publico"] as const).map(id => (
            <button key={id} type="button" className={cn("chip min-h-10", bank === id && "chip-active")}
              aria-pressed={bank === id} onClick={() => setBank(id)}>
              {id === "privado" ? "Meu Banco" : "Banco Público"}
            </button>
          ))}
        </div>
      </header>

      <DashboardToday bank={bank} />

      <section className="min-w-0 space-y-5" aria-labelledby="dashboard-performance-heading">
        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-4">
          <div className="min-w-0">
            <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-primary-text"><ChartNoAxesCombined className="size-4" aria-hidden="true" /> Análise</p>
            <h2 id="dashboard-performance-heading" className="font-display text-2xl">Desempenho</h2>
            <p className="text-sm text-muted-foreground">O período vale para os números, o gráfico e o aproveitamento por tema.</p>
          </div>
          <div role="group" aria-label="Período de desempenho" className="flex min-w-0 flex-wrap gap-2">
            {periods.map(({ days, label }) => (
              <button key={days} type="button" aria-pressed={days === period}
                className={cn("chip min-h-10", days === period && "chip-active")}
                onClick={() => setPeriod(days)}>{label}</button>
            ))}
          </div>
        </div>
        <DashboardPriorities bank={bank} pending={isPublic ? pubQueue.data ?? [] : privateQueue}
          pendingState={pendingState} stats={stats} statsState={statsState} />
        {statsState === "loading" ? <p className="paper-card p-5 text-sm text-muted-foreground" role="status">Carregando desempenho…</p>
          : statsState === "error" ? <div className="paper-card flex flex-wrap items-center gap-2 p-4 text-sm" role="alert">
              Não foi possível carregar o desempenho do Banco Público.
              <Button variant="outline" className="min-h-10" onClick={() => void pubEvents.refetch()}>Tentar novamente</Button>
            </div>
          : <>
              <DashboardPerformanceView stats={stats} tagRows={tagRows} />
              <p className="text-xs text-muted-foreground">Os números contam tentativas do histórico salvo (até as 50 mais recentes por questão). Em registros antigos sem histórico, vale a última resposta.</p>
            </>}
      </section>

      <section aria-label="Outras ferramentas de estudo" className="grid min-w-0 gap-2 border-t border-border pt-4 sm:grid-cols-2">
        <Button variant="outline" className="min-h-11 justify-start" aria-expanded={tools === "metas"} onClick={() => setTools(tools === "metas" ? null : "metas")}>
          <CalendarDays aria-hidden="true" /> Metas e calendário
        </Button>
        <Button variant="outline" className="min-h-11 justify-start" aria-expanded={tools === "cards"} onClick={() => setTools(tools === "cards" ? null : "cards")}>
          <Layers3 aria-hidden="true" /> Flashcards de apoio
        </Button>
        {tools === "metas" && <div className="min-w-0 sm:col-span-2">
          <p className="mb-2 text-sm text-muted-foreground">Metas diárias e planejamento do Meu Banco.</p>
          <PainelHome questions={priv.questions} attempts={priv.attempts} />
        </div>}
        {tools === "cards" && <div className="paper-card min-w-0 p-4 sm:col-span-2">
          <p className="mb-3 text-xs text-muted-foreground">Sugestões de revisão pelo histórico geral, fora do filtro de período.</p>
          {isPublic ? <PublicSupportCards /> : <PainelFlashcards questions={priv.questions} attempts={priv.attempts} />}
        </div>}
      </section>
    </div>
  );
}

function PublicSupportCards() {
  const [subject, setSubject] = useState("");
  const [page, setPage] = useState(0);
  const stats = usePublicStats();
  const errors = usePublicBank({ page, status: "Erradas", subject: subject ? [subject] : [] }, true);
  const topics = stats.data?.topics;
  const options = [...new Set((topics ?? []).filter(t => t.wrong > 0).map(t => t.subject))].sort();
  const pages = Math.max(1, Math.ceil(errors.total / PAGE_SIZE));
  const error = errors.error ?? stats.error;

  if (error) return <p role="alert" className="text-sm text-muted-foreground">
    Não foi possível carregar os flashcards de apoio.{" "}
    <Button variant="outline" className="min-h-10" onClick={() => { void stats.refetch(); void errors.retry(); }}>Tentar novamente</Button>
  </p>;

  return <div className="space-y-3">
    <label className="grid max-w-sm gap-1 text-sm">
      Assunto dos flashcards
      <select className="field min-h-10 w-full" value={subject} onChange={e => { setSubject(e.target.value); setPage(0); }}>
        <option value="">Todos os assuntos</option>
        {options.map(s => <option key={s}>{s}</option>)}
      </select>
    </label>
    {!topics || !errors.ready || errors.isPlaceholderData ? <p role="status">Carregando…</p>
      : <PainelFlashcards questions={errors.questions} attempts={errors.attempts} topicStats={topics} />}
    {pages > 1 && <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      <Button variant="outline" disabled={page === 0 || errors.isFetching} onClick={() => setPage(p => p - 1)}>Anterior</Button>
      <span>{page + 1} / {pages}</span>
      <Button variant="outline" disabled={page + 1 >= pages || errors.isFetching} onClick={() => setPage(p => p + 1)}>Próxima</Button>
    </div>}
  </div>;
}
