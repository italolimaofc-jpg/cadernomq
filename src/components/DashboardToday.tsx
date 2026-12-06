import { Link } from "@tanstack/react-router";
import { ArrowRight, BookOpen, Layers3, RotateCcw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { isScheduledCardDue, readLastStudyTopic, useReviewClock, type LastStudyTopic } from "@/lib/dashboard-today";
import { useFlashcards } from "@/lib/flashcards";
import { reviewTopicIsReady, usePublicReviewTopics } from "@/lib/public-review";
import { DEFAULT_CFG, getReviewCfg, inReview, waitMs } from "@/lib/review";
import { useStore } from "@/lib/store";

function TodayTile({ title, subtitle, icon: Icon, children }: {
  title: string;
  subtitle: string;
  icon: typeof RotateCcw;
  children: ReactNode;
}) {
  return (
    <article className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4">
      <div className="mb-3 grid size-9 place-items-center rounded-lg bg-primary-soft text-primary-text">
        <Icon className="size-4" aria-hidden="true" />
      </div>
      <h3 className="break-words font-semibold">{title}</h3>
      <p className="mb-3 mt-1 break-words text-sm text-muted-foreground">{subtitle}</p>
      <div className="mt-auto">{children}</div>
    </article>
  );
}

const actionClass = "inline-flex min-h-10 items-center gap-2 text-sm font-medium text-primary-text underline-offset-4 hover:underline";
export function DashboardToday({ bank }: { bank: "privado" | "publico" }) {
  const { questions, attempts, session } = useStore();
  const userId = session?.user.id;
  const { cards, ready: cardsReady } = useFlashcards();
  const now = useReviewClock();
  const [cfg, setCfg] = useState(DEFAULT_CFG);
  const [localTopic, setLocalTopic] = useState<{ userId: string | undefined; topic: LastStudyTopic | null }>();
  useEffect(() => {
    setCfg(getReviewCfg());
    setLocalTopic({ userId, topic: readLastStudyTopic(userId) });
  }, [userId]);
  const topic = localTopic?.userId === userId ? localTopic?.topic : null;
  const pub = usePublicReviewTopics(userId, cfg.goal, bank === "publico" && !!localTopic);
  const ready = bank === "publico"
    ? pub.data?.filter((row) => reviewTopicIsReady(row, cfg.gapH, now)).length
    : questions.filter((q) => inReview(attempts[q.id], cfg.goal) && waitMs(attempts[q.id], cfg.gapH, now) === 0).length;
  const due = cards.filter((card) => isScheduledCardDue(card.next_due, now)).length;
  const reviewError = bank === "publico" && pub.isError;
  const hasReady = !!ready && !reviewError;

  return (
    <section aria-labelledby="dashboard-today-title" className="space-y-3">
      <div>
        <h2 id="dashboard-today-title" className="font-display text-2xl">Estudar hoje</h2>
        <p className="text-sm text-muted-foreground">Três formas de continuar de onde parou.</p>
      </div>
      <div className="grid min-w-0 gap-3 md:grid-cols-3">
        <TodayTile icon={RotateCcw} title={ready === undefined ? "Revisão de questões" : `${ready} ${ready === 1 ? "questão pronta" : "questões prontas"}`}
          subtitle={reviewError ? "Não foi possível carregar a fila agora." : ready === undefined ? "Carregando a fila de revisão…" : "Questões que já podem contar para a revisão."}>
          {reviewError
            ? <button type="button" className={actionClass} onClick={() => void pub.refetch()}>Recarregar</button>
            : <Link to="/erros" search={{ bank, ready: hasReady }} className={actionClass}>
                {hasReady ? "Refazer agora" : "Ver revisão"} <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>}
        </TodayTile>
        <TodayTile icon={Layers3} title={!cardsReady ? "Flashcards" : `${due} ${due === 1 ? "flashcard vencido" : "flashcards vencidos"}`}
          subtitle={!cardsReady ? "Carregando cartões…" : "Cartões agendados para revisar até agora."}>
          {cardsReady && due > 0
            ? <Link to="/flashcards/estudar/$deckId" params={{ deckId: "vencidos" }} className={actionClass}>Revisar vencidos <ArrowRight className="size-4 shrink-0" aria-hidden="true" /></Link>
            : <Link to="/flashcards" className={actionClass}>Abrir flashcards <ArrowRight className="size-4 shrink-0" aria-hidden="true" /></Link>}
        </TodayTile>
        <TodayTile icon={BookOpen} title={topic?.subject ?? "Último assunto"}
          subtitle={topic ? `${topic.area} · Área de Estudo` : "Escolha um tema na Área de Estudo para poder retomá-lo aqui."}>
          <Link to="/area-estudo" search={topic ?? {}} className={actionClass}>
            {topic ? "Retomar assunto" : "Escolher assunto"} <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
        </TodayTile>
      </div>
    </section>
  );
}
