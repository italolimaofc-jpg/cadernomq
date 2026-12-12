import { PrivateBankStatus } from "@/components/PrivateBankStatus";
import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { CalendarDays, ClipboardList, Layers3 } from "lucide-react";
import { retryPrivateBank, useStore, type Question, type Attempt } from "@/lib/store";
import { usePublicReviewTopics } from "@/lib/public-review";
import { DEFAULT_CFG, getReviewCfg, inReview } from "@/lib/review";
import {
  buildPerformance,
  privatePerformanceEvents,
  type DashboardPeriod,
} from "@/lib/dashboard-performance";
import { useDashboardPublicEvents } from "@/lib/use-dashboard-public-events";
import { PainelHome } from "@/components/PainelHome";
import { DashboardErrorCards } from "@/components/DashboardErrorCards";
import { DashboardToday } from "@/components/DashboardToday";
import {
  DashboardPerformanceView,
  DashboardPriorities,
  type DashboardBank,
} from "@/components/DashboardPerformance";
import { Button } from "@/components/ui/button";

const ExamChecklists = lazy(() => import("@/components/ExamChecklists"));

export const Route = createFileRoute("/painel")({
  head: () => ({
    meta: [
      { title: "Painel de desempenho — Caderno" },
      { name: "description", content: "Veja seus acertos e erros por assunto, área ou etiqueta." },
      { property: "og:title", content: "Painel de desempenho — Caderno" },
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
  { days: 7, label: "7 dias" },
  { days: 30, label: "30 dias" },
  { days: 90, label: "90 dias" },
  { days: 0, label: "Tudo" },
];

function Painel() {
  const priv = useStore();
  const uid = priv.session?.user.id;
  const [bank, setBank] = useState<DashboardBank>("privado");
  const [period, setPeriod] = useState<DashboardPeriod>(30);
  const [checklistsOpen, setChecklistsOpen] = useState(false);
  const [goal, setGoal] = useState(DEFAULT_CFG.goal);
  const [tools, setTools] = useState<"metas" | "cards" | null>(null);
  useEffect(() => {
    setGoal(getReviewCfg().goal);
  }, []);

  const isPublic = bank === "publico";
  const pubEvents = useDashboardPublicEvents(uid, isPublic);
  const pubQueue = usePublicReviewTopics(uid, goal, isPublic);

  const privateEvents = useMemo(
    () => privatePerformanceEvents(priv.questions, priv.attempts),
    [priv.questions, priv.attempts],
  );
  const stats = useMemo(
    () => buildPerformance(isPublic ? (pubEvents.data ?? []) : privateEvents, period),
    [isPublic, pubEvents.data, privateEvents, period],
  );
  const tagRows = useMemo(
    () =>
      isPublic
        ? undefined
        : buildPerformance(
            privateEvents.flatMap((e) => {
              const tags = priv.tags[e.questionId];
              return [...new Set(tags?.length ? tags : ["Sem etiqueta"])].map((tag) => ({
                ...e,
                area: tag === "Sem etiqueta" ? tag : `#${tag}`,
              }));
            }),
            period,
          ).areas,
    [isPublic, privateEvents, priv.tags, period],
  );
  const privateQueue = useMemo(
    () => priv.questions.filter((q) => inReview(priv.attempts[q.id], goal)),
    [priv.questions, priv.attempts, goal],
  );
  const pendingState = isPublic
    ? (pubQueue.isError ? "error" : !pubQueue.data ? "loading" : "ready")
    : priv.bankStatus;
  const statsState = isPublic
    ? (pubEvents.isError ? "error" : !pubEvents.data ? "loading" : "ready")
    : priv.bankStatus;

  return (
    <div className="mx-auto min-w-0 max-w-6xl space-y-8 pb-5 sm:space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b border-border pb-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="study-title">Painel</h1>
          <p className="mt-2 text-base text-muted-foreground">
            Acompanhe seu estudo e organize suas revisões.
          </p>
        </div>
        <div role="group" aria-label="Banco do painel" className="flex flex-wrap gap-2">
          {(["privado", "publico"] as const).map((id) => (
            <button
              key={id}
              type="button"
              className="study-toggle"
              aria-pressed={bank === id}
              onClick={() => setBank(id)}
            >
              {id === "privado" ? "Meu Banco" : "Banco Público"}
            </button>
          ))}
        </div>
      </header>

      <DashboardToday bank={bank} />

      {uid && (
        <section className="paper-card overflow-hidden" aria-label="Checklist de provas">
          <button type="button" aria-expanded={checklistsOpen} aria-controls="exam-checklists-panel"
            className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-start sm:px-5"
            onClick={() => setChecklistsOpen(!checklistsOpen)}>
            <span className="flex min-w-0 items-center gap-2 font-semibold"><ClipboardList className="size-5 shrink-0 text-primary-text" aria-hidden="true" /> Checklist de provas</span>
            <span className="text-xs text-muted-foreground">{checklistsOpen ? "Recolher" : "Abrir"}</span>
          </button>
          <div id="exam-checklists-panel" hidden={!checklistsOpen}>
            {checklistsOpen && <Suspense fallback={<p className="px-4 pb-4 text-sm text-muted-foreground" role="status">Carregando checklists…</p>}><ExamChecklists key={uid} owner={uid} /></Suspense>}
          </div>
        </section>
      )}

      <div className="grid min-w-0 gap-8 border-t border-border pt-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-4" aria-labelledby="dashboard-performance-heading">
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <h2 id="dashboard-performance-heading" className="study-section-title">
              Desempenho
            </h2>
            <div role="group" aria-label="Período de desempenho" className="flex flex-wrap">
              {periods.map(({ days, label }) => (
                <button
                  key={days}
                  type="button"
                  aria-pressed={days === period}
                  className="study-toggle"
                  onClick={() => setPeriod(days)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {!isPublic && priv.bankStatus !== "ready" ? (
            <PrivateBankStatus status={priv.bankStatus} className="py-4 text-sm text-muted-foreground" />
          ) : statsState === "loading" ? (
            <p className="py-4 text-sm text-muted-foreground" role="status">
              Carregando desempenho…
            </p>
          ) : statsState === "error" ? (
            <div className="flex flex-wrap items-center gap-2 py-4 text-sm" role="alert">
              Não foi possível carregar o desempenho do Banco Público.
              <Button
                variant="outline"
                className="min-h-10"
                onClick={() => void pubEvents.refetch()}
              >
                Tentar novamente
              </Button>
            </div>
          ) : (
            <>
              <DashboardPerformanceView stats={stats} tagRows={tagRows} />
              <p className="text-sm text-muted-foreground">
                O período considera até as 50 tentativas mais recentes por questão. Em registros sem
                histórico, vale a última resposta.
              </p>
            </>
          )}
        </section>
        <div className="min-w-0 border-t border-border pt-5 lg:border-s lg:border-t-0 lg:ps-6 lg:pt-0">
          <DashboardPriorities
            bank={bank}
            pending={isPublic ? (pubQueue.data ?? []) : privateQueue}
            pendingState={pendingState}
            stats={stats}
            statsState={statsState}
          />
        </div>
      </div>

      <section
        aria-label="Outras ferramentas de estudo"
        className="grid min-w-0 gap-x-5 border-t border-border pt-4 sm:grid-cols-2"
      >
        <Button
          variant="ghost"
          className="min-h-11 justify-start whitespace-normal px-0 text-start"
          aria-expanded={tools === "metas"}
          onClick={() => setTools(tools === "metas" ? null : "metas")}
        >
          <CalendarDays aria-hidden="true" /> Metas e calendário
        </Button>
        <Button
          variant="ghost"
          className="min-h-11 justify-start whitespace-normal px-0 text-start"
          aria-expanded={tools === "cards"}
          onClick={() => setTools(tools === "cards" ? null : "cards")}
        >
          <Layers3 aria-hidden="true" /> Criar flashcards dos seus erros
        </Button>
        {tools === "metas" && (
          <div className="min-w-0 sm:col-span-2">
            <p className="mb-2 text-sm text-muted-foreground">
              Metas diárias e planejamento do Meu Banco.
            </p>
            {priv.bankStatus === "ready" ? (
              <PainelHome questions={priv.questions} attempts={priv.attempts} owner={uid} />
            ) : (
              <PrivateBankStatus status={priv.bankStatus} className="py-4 text-sm text-muted-foreground" />
            )}
          </div>
        )}
        {tools === "cards" && (
          <div className="min-w-0 sm:col-span-2">
            <DashboardErrorCards
              key={bank}
              bank={bank}
              rows={isPublic ? (pubQueue.data ?? []) : privateQueue}
              status={pendingState}
              onRetry={() => void (isPublic ? pubQueue.refetch() : retryPrivateBank())}
            />
          </div>
        )}
      </section>
    </div>
  );
}
