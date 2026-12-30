import { EditorialPageHeading } from "@/components/EditorialPageHeading";
import { isNativeShell } from "@/lib/platform";
import { PrivateBankStatus } from "@/components/PrivateBankStatus";
import { readSimuladoDrafts, SIMULADO_TTL_MS, type SimuladoDraft } from "@/lib/simulado-draft";
import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ClipboardList,
  Layers3,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileText,
} from "lucide-react";
import { retryPrivateBank, useStore, type Question, type Attempt } from "@/lib/store";
import { usePublicReviewTopics } from "@/lib/public-review";
import { useReviewConfig } from "@/hooks/use-review-config";
import { inReview } from "@/lib/review";
import {
  buildPerformance,
  privatePerformanceEvents,
  type DashboardDay,
  type DashboardPeriod,
} from "@/lib/dashboard-performance";
import { useDashboardPublicEvents } from "@/lib/use-dashboard-public-events";
import { PainelHome } from "@/components/PainelHome";
import { DashboardErrorCards } from "@/components/DashboardErrorCards";
import { DashboardToday } from "@/components/DashboardToday";
import { DailyQuestionCard } from "@/components/DailyQuestionCard";
import {
  ChartValues,
  DashboardPerformanceView,
  DashboardPriorities,
  type DashboardBank,
} from "@/components/DashboardPerformance";
import { Button } from "@/components/ui/button";

const ExamChecklists = lazy(() => import("@/components/ExamChecklists"));
const ExamIncidencePanel = lazy(() => import("@/components/ExamIncidencePanel"));
const DashboardPerformanceChart = lazy(() => import("@/components/DashboardPerformanceChart"));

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
type PainelSection = "hoje" | "desempenho" | "planejamento";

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
        if (a.correct) r.right++;
        else r.wrong++;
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
  { days: 84, label: "12 semanas" },
  { days: 90, label: "90 dias" },
  { days: 0, label: "Tudo" },
];

const sections: { id: PainelSection; label: string }[] = [
  { id: "hoje", label: "Hoje" },
  { id: "desempenho", label: "Desempenho" },
  { id: "planejamento", label: "Planejamento" },
];

function compactChart(days: readonly DashboardDay[]) {
  const grouped = new Map<string, { date: string; total: number; right: number }>();
  const monthly = days.length > 95;
  for (const d of days) {
    const date = monthly ? d.date.slice(0, 7) : d.date;
    const row = grouped.get(date) ?? { date, total: 0, right: 0 };
    row.total += d.total;
    row.right += d.right;
    grouped.set(date, row);
  }
  return [...grouped.values()].map((r) => ({
    ...r,
    accuracy: r.total > 0 ? Math.round((r.right * 100) / r.total) : null,
  }));
}

function shortDate(date: string) {
  const [y, m, d] = date.split("-");
  return d ? `${d}/${m}` : `${m}/${y}`;
}

function Painel() {
  const priv = useStore();
  const uid = priv.session?.user.id;
  const [resume, setResume] = useState<SimuladoDraft>();
  useEffect(() => {
    try {
      setResume(
        uid
          ? readSimuladoDrafts(localStorage, uid).find(
              (d) => Object.keys(d.attempts).length < d.exam.length,
            )
          : undefined,
      );
    } catch {
      setResume(undefined);
    }
  }, [uid]);
  const [checklistsOpen, setChecklistsOpen] = useState(false);
  const [tools, setTools] = useState<"metas" | "cards" | null>(null);
  const [section, setSection] = useState<PainelSection>("hoje");
  const [bank, setBank] = useState<DashboardBank>("privado");
  const [period, setPeriod] = useState<DashboardPeriod>(30);
  const {
    cfg: { goal },
  } = useReviewConfig();

  const isPublic = bank === "publico";
  const performanceVisible = isNativeShell || section !== "planejamento";
  const detailsVisible = isNativeShell || section === "desempenho";
  const pubEvents = useDashboardPublicEvents(uid, isPublic && performanceVisible);
  const pubQueue = usePublicReviewTopics(uid, goal, isPublic && detailsVisible);

  const privateEvents = useMemo(
    () =>
      !isPublic && performanceVisible
        ? privatePerformanceEvents(priv.questions, priv.attempts)
        : [],
    [isPublic, performanceVisible, priv.questions, priv.attempts],
  );
  const stats = useMemo(
    () =>
      buildPerformance(
        performanceVisible ? (isPublic ? (pubEvents.data ?? []) : privateEvents) : [],
        period,
      ),
    [performanceVisible, isPublic, pubEvents.data, privateEvents, period],
  );
  const compactSeries = useMemo(
    () => (!isNativeShell && section === "hoje" ? compactChart(stats.days) : []),
    [section, stats.days],
  );
  const tagRows = useMemo(
    () =>
      isPublic || !detailsVisible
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
    [isPublic, detailsVisible, privateEvents, priv.tags, period],
  );
  const privateQueue = useMemo(
    () =>
      !isPublic && detailsVisible
        ? priv.questions.filter((q) => inReview(priv.attempts[q.id], goal))
        : [],
    [isPublic, detailsVisible, priv.questions, priv.attempts, goal],
  );
  const pendingState = isPublic
    ? pubQueue.isError
      ? "error"
      : !pubQueue.data
        ? "loading"
        : "ready"
    : priv.bankStatus;
  const statsState = isPublic
    ? pubEvents.isError
      ? "error"
      : !pubEvents.data
        ? "loading"
        : "ready"
    : priv.bankStatus;
  const accuracy = stats.total > 0 ? Math.round((stats.right * 100) / stats.total) : null;

  const shortcuts = (
    <div className="dashboard-shortcuts flex flex-wrap gap-x-3 text-sm">
      <Link
        className="quiet-action"
        to={
          priv.questions.length && !isPublic
            ? isNativeShell
              ? "/"
              : "/meu-banco"
            : "/banco-publico"
        }
      >
        {!priv.questions.length ? "Explorar Banco Público" : "Resolver questões"}
      </Link>
      <Link className="quiet-action" to="/area-estudo">
        Escolher assunto
      </Link>
      <Link className="quiet-action" to="/erros">
        Revisar erros
      </Link>
      <Link className="quiet-action" to="/flashcards" aria-label="Revisar flashcards">
        {isNativeShell ? "Revisar flashcards" : <><span className="editorial-shortcut-long">Revisar </span>Flashcards</>}
      </Link>
      <Link className="quiet-action" to="/simulado">
        {resume
          ? "Retomar simulado · " +
            resume.exam.length +
            " questões até " +
            new Date(resume.updatedAt + SIMULADO_TTL_MS).toLocaleString("pt-BR")
          : "Simulado"}
      </Link>
    </div>
  );
  if (isNativeShell)
    return (
      <div className="mx-auto min-w-0 max-w-6xl space-y-8 pb-5 sm:space-y-10">
        <header className="flex flex-wrap items-end justify-between gap-2 border-b border-border pb-3 sm:gap-4">
          <div className="min-w-0">
            <h1 className="study-title">Painel</h1>
            {shortcuts}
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

        <DashboardToday
          bank={bank}
          dailyQuestion={uid ? <DailyQuestionCard key={uid} owner={uid} /> : null}
        />

        {uid && (
          <section className="paper-card overflow-hidden" aria-label="Checklist de provas">
            <button
              type="button"
              aria-expanded={checklistsOpen}
              aria-controls="exam-checklists-panel"
              className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-start sm:px-5"
              onClick={() => setChecklistsOpen(!checklistsOpen)}
            >
              <span className="flex min-w-0 items-center gap-2 font-semibold">
                <ClipboardList className="size-5 shrink-0 text-primary-text" aria-hidden="true" />{" "}
                Checklist de provas
              </span>
              <span className="text-xs text-muted-foreground">
                {checklistsOpen ? "Recolher" : "Abrir"}
              </span>
            </button>
            <div id="exam-checklists-panel" hidden={!checklistsOpen}>
              {checklistsOpen && (
                <Suspense
                  fallback={
                    <p className="px-4 pb-4 text-sm text-muted-foreground" role="status">
                      Carregando checklists…
                    </p>
                  }
                >
                  <ExamChecklists key={uid} owner={uid} />
                </Suspense>
              )}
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
              <PrivateBankStatus
                status={priv.bankStatus}
                className="py-4 text-sm text-muted-foreground"
              />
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
                  O período considera até as 50 tentativas mais recentes por questão. Em registros
                  sem histórico, vale a última resposta.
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
                <PainelHome
                  questions={priv.questions}
                  attempts={priv.attempts}
                  {...(uid ? { owner: uid } : {})}
                />
              ) : (
                <PrivateBankStatus
                  status={priv.bankStatus}
                  className="py-4 text-sm text-muted-foreground"
                />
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

  const planningChecklists = uid ? (
    <section aria-labelledby="planning-checklists-heading" className="planning-card min-w-0">
      <div className="planning-card-heading"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-wine)] text-primary-text"><ClipboardList className="size-5" aria-hidden="true"/></span><div className="min-w-0"><h2 id="planning-checklists-heading" className="study-section-title">Checklist de provas</h2><p className="mt-1 text-xs text-muted-foreground">Organize os assuntos da sua prova.</p></div></div>
      <Suspense fallback={<p className="py-4 text-sm text-muted-foreground" role="status">Carregando checklists.</p>}>
        <ExamChecklists key={uid} owner={uid} planning />
      </Suspense>
    </section>
  ) : null;

  return (
    <div className="mx-auto min-w-0 max-w-6xl dashboard-page space-y-6 pb-8 sm:space-y-8" data-dashboard-section={section}>
      <header className="editorial-dashboard-header space-y-4">
        <EditorialPageHeading
          kicker={section === "planejamento" ? "Painel / Planejamento" : section === "desempenho" ? "Painel / Desempenho" : "Painel / Seu estudo"}
          title={section === "planejamento" ? "Seu planejamento" : section === "desempenho" ? "Seu desempenho" : "Seu estudo hoje"}
          description={section === "planejamento" ? "Organize seus estudos, acompanhe metas e prepare-se para a próxima prova." : section === "desempenho" ? "Entenda sua evolução e descubra o que merece mais atenção." : "Um lugar para retomar o estudo e avançar um pouco a cada dia."}
          art={section === "planejamento" ? "calendario" : section === "desempenho" ? "questoes" : "espiral"}
        >
          <span className="editorial-date">{new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</span>
        </EditorialPageHeading>
        <div className="editorial-bank-tabs-row">
        <div className="editorial-bank-selector">
          <div role="group" aria-label="Banco do painel" className="flex flex-wrap gap-1.5">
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
        </div>
        <div role="group" aria-label="Seções do painel" className="dashboard-section-tabs">
          {sections.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={section === item.id}
              className="study-toggle"
              onClick={() => setSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        </div>
        {shortcuts}
      </header>

      {section === "hoje" && (
        <div className="space-y-8">
          <DashboardToday
            bank={bank}
            onOpenChecklist={() => setSection("planejamento")}
            dailyQuestion={uid ? <DailyQuestionCard key={uid} owner={uid} /> : null}
          />

          <section
            className="min-w-0 space-y-4 border-t border-border pt-6"
            aria-labelledby="dashboard-today-perf"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-baseline gap-3">
                <h2 id="dashboard-today-perf" className="study-section-title">
                  Ritmo de estudo
                </h2>
                <button
                  type="button"
                  onClick={() => setSection("desempenho")}
                  className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary-text hover:underline"
                >
                  Detalhar <ArrowRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <div role="group" aria-label="Período de desempenho" className="flex flex-wrap gap-1">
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
              <PrivateBankStatus
                status={priv.bankStatus}
                className="py-4 text-sm text-muted-foreground"
              />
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
            ) : stats.total === 0 ? (
              <p className="status-panel text-sm">
                Nenhuma resposta registrada neste período e banco.
              </p>
            ) : (
              <div className="grid min-w-0 items-center gap-6 md:grid-cols-[minmax(9rem,1fr)_minmax(0,3fr)] lg:gap-10">
                <dl className="dashboard-indicators divide-y divide-border border-y border-border">
                  {(
                    [
                      {
                        label: "Respostas",
                        value: stats.total.toLocaleString("pt-BR"),
                        Icon: FileText,
                      },
                      {
                        label: "Corretas",
                        value: stats.right.toLocaleString("pt-BR"),
                        Icon: CheckCircle2,
                      },
                      {
                        label: "Percentual",
                        value: accuracy === null ? "—" : `${accuracy}%`,
                        Icon: BarChart3,
                      },
                    ] as const
                  ).map(({ label, value, Icon }) => (
                    <div key={label} className="flex items-center justify-between gap-3 py-3.5">
                      <dt className="flex items-center gap-2.5 text-sm text-muted-foreground">
                        <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>{label}</span>
                      </dt>
                      <dd className="text-lg font-semibold tabular-nums text-foreground">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="min-w-0">
                  <div aria-hidden="true">
                    <Suspense
                      fallback={
                        <p className="text-sm text-muted-foreground">Carregando gráfico…</p>
                      }
                    >
                      <DashboardPerformanceChart chart={compactSeries} formatDate={shortDate} />
                    </Suspense>
                  </div>
                  <ChartValues chart={compactSeries} />
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {section === "desempenho" && (
        <div className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          <section className="min-w-0 space-y-4" aria-labelledby="dashboard-performance-heading">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h2 id="dashboard-performance-heading" className="study-section-title">
                Desempenho
              </h2>
              <div role="group" aria-label="Período de desempenho" className="flex flex-wrap gap-1">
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
              <PrivateBankStatus
                status={priv.bankStatus}
                className="py-4 text-sm text-muted-foreground"
              />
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
                  O período considera até as 50 tentativas mais recentes por questão. Em registros
                  sem histórico, vale a última resposta.
                </p>
              </>
            )}
          </section>
          <div className="min-w-0 space-y-6 border-t border-border pt-5 lg:border-s lg:border-t-0 lg:ps-6 lg:pt-0">
            <DashboardPriorities
              bank={bank}
              pending={isPublic ? (pubQueue.data ?? []) : privateQueue}
              pendingState={pendingState}
              stats={stats}
              statsState={statsState}
            />
            <div className="border-t border-border pt-5">
              <h3 className="mb-2 font-semibold">Revisar erros por tema</h3>
              <DashboardErrorCards
                key={bank}
                bank={bank}
                rows={isPublic ? (pubQueue.data ?? []) : privateQueue}
                status={pendingState}
                onRetry={() => void (isPublic ? pubQueue.refetch() : retryPrivateBank())}
              />
            </div>
          </div>
        </div>
      )}

      {section === "planejamento" && (
        <div className="editorial-planning-content space-y-8">
          <section aria-labelledby="planning-goals-heading" className="space-y-3">
            <div>
              <h2 id="planning-goals-heading" className="study-section-title">
                Metas e calendário
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Metas diárias e planejamento do Meu Banco.
              </p>
            </div>
            {priv.bankStatus === "ready" ? (
              <PainelHome
                questions={priv.questions}
                attempts={priv.attempts}
                {...(uid ? { owner: uid } : {})}
                calendarAside={
                  <div className="editorial-planning-sidebar">
                    {planningChecklists}
                    {uid && <Suspense fallback={<p role="status" className="py-4 text-sm text-muted-foreground">Carregando incidência de provas.</p>}><ExamIncidencePanel key={uid} owner={uid}/></Suspense>}
                  </div>
                }
              />
            ) : (
              <>
                <PrivateBankStatus status={priv.bankStatus} className="py-4 text-sm text-muted-foreground" />
                {planningChecklists}
              </>
            )}
          </section>

          {uid && priv.bankStatus !== "ready" && <Suspense fallback={<p role="status" className="py-4 text-sm text-muted-foreground">Carregando incidência de provas.</p>}><ExamIncidencePanel key={uid} owner={uid}/></Suspense>}

        </div>
      )}
    </div>
  );
}
