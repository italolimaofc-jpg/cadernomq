import { Link } from "@tanstack/react-router";
import { ArrowRight, BookOpen, Layers3, RotateCcw } from "lucide-react";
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
import { DEFAULT_CFG, getReviewCfg, inReview, waitMs } from "@/lib/review";
import { retryPrivateBank, useStore } from "@/lib/store";

function StudyAction({
  title,
  description,
  icon: Icon,
  primary,
  children,
}: {
  title: string;
  description: string;
  icon: typeof RotateCcw;
  primary?: boolean;
  children: ReactNode;
}) {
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

const actionClass =
  "inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-medium text-primary-text underline underline-offset-4";
const primaryActionClass = "btn-primary min-h-11 gap-2 text-sm";

export function DashboardToday({ bank }: { bank: "privado" | "publico" }) {
  const { questions, attempts, session, bankStatus } = useStore();
  const userId = session?.user.id;
  const { overview: cards, ready: cardsReady, loadError } = useFlashcards("overview");
  const now = useReviewClock();
  const [cfg, setCfg] = useState(DEFAULT_CFG);
  const [localTopic, setLocalTopic] = useState<{
    userId: string | undefined;
    topic: LastStudyTopic | null;
  }>();
  useEffect(() => {
    setCfg(getReviewCfg());
    setLocalTopic({ userId, topic: readLastStudyTopic(userId) });
  }, [userId]);
  const topic = localTopic?.userId === userId ? localTopic?.topic : null;
  const pub = usePublicReviewTopics(userId, cfg.goal, bank === "publico" && !!localTopic);
  const ready =
    bank === "publico"
      ? pub.data?.filter((row) => reviewTopicIsReady(row, cfg.gapH, now)).length
      : bankStatus === "ready"
        ? questions.filter(
            (q) => inReview(attempts[q.id], cfg.goal) && waitMs(attempts[q.id], cfg.gapH, now) === 0,
          ).length
        : undefined;
  const due = cards.filter((card) => isScheduledCardDue(card.next_due, now)).length;
  const reviewError = bank === "publico" ? pub.isError : bankStatus === "error";
  const hasReady = !!ready && !reviewError;

  const arrow = <ArrowRight className="size-4 shrink-0" aria-hidden="true" />;
  const review = (
    <StudyAction
      icon={RotateCcw}
      primary={hasReady}
      title={
        ready === undefined
          ? "Revisão de questões"
          : `${ready} ${ready === 1 ? "questão pronta" : "questões prontas"}`
      }
      description={
        reviewError
          ? "Não foi possível carregar a fila agora."
          : ready === undefined
            ? "Carregando a fila de revisão…"
            : hasReady
              ? "Refaça questões que já podem contar para a revisão."
              : "Consulte suas pendências e veja quando revisar."
      }
    >
      {reviewError ? (
        <button type="button" className={actionClass} onClick={() => void (bank === "publico" ? pub.refetch() : retryPrivateBank())}>
          Recarregar
        </button>
      ) : (
        <Link
          to="/erros"
          search={{ bank, ready: hasReady }}
          className={hasReady ? primaryActionClass : actionClass}
        >
          {hasReady ? "Refazer agora" : "Ver revisão"} {arrow}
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
        {topic ? "Retomar assunto" : "Escolher assunto"} {arrow}
      </Link>
    </StudyAction>
  );

  return (
    <section aria-labelledby="dashboard-today-title" className="space-y-3">
      <h2 id="dashboard-today-title" className="study-section-title">
        Estudar hoje
      </h2>
      <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] md:gap-8">
        {hasReady ? review : study}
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
              loadError ? "Não foi possível confirmar os vencimentos."
                : !cardsReady
                ? "Carregando cartões…"
                : due
                  ? "Cartões agendados para revisão."
                  : "Nenhum cartão agendado para agora."
            }
          >
            {loadError ? <FlashcardLoadStatus scope={loadError} /> : cardsReady && due > 0 ? (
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
