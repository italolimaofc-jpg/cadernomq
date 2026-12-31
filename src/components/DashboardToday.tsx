import { LoadingLine } from "@/components/ui/skeleton";
import { isNativeShell } from "@/lib/platform";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronRight,
  FileText,
  Layers3,
  RotateCcw,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import {
  isScheduledCardDue,
  readLastStudyTopic,
  useReviewClock,
  type LastStudyTopic,
} from "@/lib/dashboard-today";
import { useFlashcards } from "@/lib/flashcards";
import { FlashcardLoadStatus } from "./FlashcardLoadStatus";
import { reviewTopicIsReady, usePublicReviewTopics } from "@/lib/public-review";
import { useReviewConfig } from "@/hooks/use-review-config";
import { inReview, waitMs } from "@/lib/review";
import { retryPrivateBank, useStore } from "@/lib/store";
import { DashboardTodayPlan } from "./DashboardTodayPlan";

function StudyAction({
  title,
  description,
  icon: Icon,
  primary,
  illustration = "espiral",
  children,
}: {
  title: string;
  description: React.ReactNode;
  icon: typeof RotateCcw;
  primary?: boolean;
  illustration?: "espiral" | "revisao";
  children: ReactNode;
}) {
  if (isNativeShell) {
    if (primary) {
      return (
        <article className="flex min-w-0 flex-col items-start justify-center gap-4 rounded-xl border border-border bg-card p-5 sm:p-8">
          <div className="flex items-center gap-2 text-sm font-medium text-primary-text">
            <Icon className="size-4" aria-hidden="true" /> Próxima ação
          </div>
          <div>
            <h3 className="study-section-title">{title}</h3>
            <p className="mt-2 max-w-prose text-muted-foreground">{description}</p>
          </div>
          {children}
        </article>
      );
    }
    return (
      <article className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-3 py-3">
        <Icon className="mt-1 size-[18px] text-muted-foreground" aria-hidden="true" />
        <div>
          <h3 className="font-semibold">{title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          {children}
        </div>
      </article>
    );
  }
  if (primary) {
    return (
      <article className="hero-wine-surface dashboard-study-hero flex min-w-0 items-center justify-between gap-2 p-4 sm:gap-5 sm:p-7">
        <div className="min-w-0 flex-1 space-y-3">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide uppercase dashboard-hero-eyebrow">
            <Icon className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            Seu caderno
          </p>
          <div className="space-y-1">
            <h3 className="font-display text-2xl leading-tight font-semibold text-foreground sm:text-3xl">
              {title}
            </h3>
            <p className="max-w-prose text-sm dashboard-hero-description sm:text-base">{description}</p>
          </div>
          <div className="pt-1 flex flex-wrap items-center gap-2">{children}<Link to="/banco-publico" className="btn-primary dashboard-open-bank">Abrir Banco <ArrowRight className="size-4" aria-hidden="true" /></Link></div>
        </div>
        <img src={`/editorial/a2/${illustration}.svg`} alt="" aria-hidden="true" className="editorial-dashboard-today-art" width={180} height={130} draggable={false} />
      </article>
    );
  }
  return (
    <article className="flex min-w-0 items-center gap-3.5 py-3">
      <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-card text-muted-foreground">
        <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <p className="break-words text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </article>
  );
}

const actionClass = isNativeShell
  ? "inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-primary-text underline underline-offset-4"
  : "inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-primary-text transition-colors hover:bg-brand-wine/60 hover:text-foreground";
const primaryActionClass = isNativeShell
  ? "btn-primary min-h-11 gap-2 text-sm"
  : "btn-primary min-h-11 px-5 text-sm shadow-sm";

export function DashboardToday({
  bank,
  onOpenChecklist,
  dailyQuestion,
}: {
  bank: "privado" | "publico";
  onOpenChecklist?: () => void;
  dailyQuestion?: ReactNode;
}) {
  const { questions, attempts, session, bankStatus } = useStore();
  const userId = session?.user.id;
  const { overview: cards, ready: cardsReady, loadError } = useFlashcards("overview");
  const now = useReviewClock();
  const { cfg } = useReviewConfig();
  const [localTopic, setLocalTopic] = useState<{
    userId: string | undefined;
    topic: LastStudyTopic | null;
  }>();
  useEffect(() => {
    setLocalTopic({ userId, topic: readLastStudyTopic(userId) });
  }, [userId]);
  const topic = localTopic?.userId === userId ? localTopic?.topic : null;
  const pub = usePublicReviewTopics(userId, cfg.goal, bank === "publico" && !!localTopic);
  const ready =
    bank === "publico"
      ? pub.data?.filter((row) => reviewTopicIsReady(row, cfg.gapH, now)).length
      : bankStatus === "ready"
        ? questions.filter(
            (q) =>
              inReview(attempts[q.id], cfg.goal) && waitMs(attempts[q.id], cfg.gapH, now) === 0,
          ).length
        : undefined;
  const fresh = cards.filter((card) => card.next_due === null).length;
  const due = cards.filter((card) => isScheduledCardDue(card.next_due, now)).length;
  const reviewError = bank === "publico" ? pub.isError && !pub.data : bankStatus === "error";
  const hasReady = !!ready && !reviewError;

  const arrow = <ArrowRight className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
  const chevron = (
    <ChevronRight
      className="size-4 shrink-0 text-muted-foreground"
      strokeWidth={1.75}
      aria-hidden="true"
    />
  );
  const review = (
    <StudyAction
      icon={hasReady ? RotateCcw : FileText}
      primary={hasReady}
      illustration="revisao"
      title={
        ready === undefined
          ? "Revisão de questões"
          : `${ready} ${ready === 1 ? "questão pronta" : "questões prontas"}`
      }
      description={
        reviewError
          ? "Não foi possível carregar a fila agora."
          : ready === undefined
            ? <LoadingLine label="Carregando a fila de revisão…" />
            : hasReady
              ? "Refaça questões que já podem contar para a revisão."
              : "Consulte suas pendências e veja quando revisar."
      }
    >
      {reviewError ? (
        <button
          type="button"
          className={actionClass}
          onClick={() => void (bank === "publico" ? pub.refetch() : retryPrivateBank())}
        >
          Recarregar
        </button>
      ) : (
        <Link
          to="/erros"
          search={{ bank, ready: hasReady }}
          className={hasReady ? primaryActionClass : actionClass}
        >
          {hasReady ? "Refazer agora" : "Ver revisão"} {hasReady || isNativeShell ? arrow : chevron}
        </Link>
      )}
    </StudyAction>
  );
  const study = (
    <StudyAction
      icon={BookOpen}
      primary={!hasReady}
      title={topic?.subject ?? "Estudar por assunto"}
      description={topic ? `${topic.area} · Área de Estudo` : "Escolha um tema na Área de Estudo."}
    >
      <Link
        to="/area-estudo"
        search={topic ?? {}}
        className={hasReady ? actionClass : primaryActionClass}
      >
        {topic ? "Retomar assunto" : "Escolher assunto"}{" "}
        {hasReady && !isNativeShell ? chevron : arrow}
      </Link>
    </StudyAction>
  );

  const primaryAction = hasReady ? review : study;
  const primaryColumn = dailyQuestion ? (
    <div className="min-w-0 space-y-4">
      {primaryAction}
      {dailyQuestion}
    </div>
  ) : (
    primaryAction
  );

  if (isNativeShell) {
    return (
      <section aria-labelledby="dashboard-today-title" className="space-y-3">
        <h2 id="dashboard-today-title" className="study-section-title">
          Estudar hoje
        </h2>
        <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] md:gap-8">
          {primaryColumn}
          <div className="divide-y divide-border border-b border-border">
            {hasReady ? study : review}
            <StudyAction
              icon={Layers3}
              title={
                !cardsReady || loadError
                  ? "Flashcards"
                  : `${due} ${due === 1 ? "flashcard vencido" : "flashcards vencidos"}`
              }
              description={
                loadError
                  ? "Não foi possível confirmar os vencimentos."
                  : !cardsReady
                    ? <LoadingLine label="Carregando cartões…" />
                    : due
                      ? "Cartões agendados para revisão."
                      : "Nenhum cartão agendado para agora."
              }
            >
              {loadError ? (
                <FlashcardLoadStatus scope={loadError} />
              ) : cardsReady && due > 0 ? (
                <Link
                  to="/flashcards/estudar/$deckId"
                  params={{ deckId: "vencidos" }}
                  className={actionClass}
                >
                  Revisar vencidos {arrow}
                </Link>
              ) : (
                <Link to="/flashcards" className={actionClass}>
                  Abrir flashcards {arrow}
                </Link>
              )}
            </StudyAction>
          </div>
        </div>
      </section>
    );
  }
  return (
    <section aria-labelledby="dashboard-today-title" className="space-y-4">
      <h2 id="dashboard-today-title" className="sr-only">
        Estudar hoje
      </h2>
      {primaryAction}
      <div className="dashboard-today-secondary grid min-w-0 items-start gap-6 lg:gap-8">
        <div className="dashboard-daily min-w-0 empty:hidden">{dailyQuestion}</div>
        <div className="min-w-0 space-y-2">
          <h3 className="study-section-title">Para revisar</h3>
          {cardsReady && !loadError && (
            <p className="text-sm text-muted-foreground">
              {fresh} novos · {due} vencidos · {fresh + due} para hoje
            </p>
          )}
          <div className="divide-y divide-border border-y border-border">
            {hasReady ? study : review}
            <StudyAction
              icon={Layers3}
              title={
                !cardsReady || loadError
                  ? "Flashcards"
                  : `${due} ${due === 1 ? "flashcard vencido" : "flashcards vencidos"}`
              }
              description={
                loadError
                  ? "Não foi possível confirmar os vencimentos."
                  : !cardsReady
                    ? <LoadingLine label="Carregando cartões…" />
                    : fresh
                      ? "Há novos cartões para estudar."
                      : due
                        ? "Cartões agendados para revisão."
                        : "Nenhum cartão agendado para agora."
              }
            >
              {loadError ? (
                <FlashcardLoadStatus scope={loadError} />
              ) : cardsReady && fresh > 0 && !due ? (
                <Link
                  className={actionClass}
                  to="/flashcards/estudar/$deckId"
                  params={{ deckId: "hoje" }}
                >
                  Começar revisão
                </Link>
              ) : cardsReady && due > 0 ? (
                <Link
                  to="/flashcards/estudar/$deckId"
                  params={{ deckId: "vencidos" }}
                  className={actionClass}
                >
                  Revisar vencidos {chevron}
                </Link>
              ) : (
                <Link to="/flashcards" className={actionClass}>
                  Abrir flashcards {chevron}
                </Link>
              )}
            </StudyAction>
            {onOpenChecklist && (
              <article className="flex min-w-0 items-center gap-3.5 py-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-card text-muted-foreground">
                  <CalendarDays className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-foreground">Checklist de provas</h3>
                  <p className="truncate text-xs text-muted-foreground">
                    Metas diárias, datas e assuntos por prova
                  </p>
                </div>
                <button type="button" onClick={onOpenChecklist} className={actionClass}>
                  Abrir {chevron}
                </button>
              </article>
            )}
          </div>
        </div>
      </div>
      {userId && <DashboardTodayPlan owner={userId} onOpenChecklist={onOpenChecklist} />}
    </section>
  );
}
