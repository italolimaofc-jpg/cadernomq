import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import {
  PANEL_PLAN_EVENT,
  readPanelPlan,
  readChecklist,
  checklistStorageKey,
  type PlannedExam,
  type TopicItem,
} from "@/lib/exam-checklists";

/** The existing local planning records, surfaced without a second backend query. */
export function DashboardTodayPlan({
  owner,
  onOpenChecklist,
}: {
  owner: string;
  onOpenChecklist?: (() => void) | undefined;
}) {
  const [view, setView] = useState<{ owner: string; exam?: PlannedExam; topics: TopicItem[]; days?: number; expired?: boolean }>({
    owner,
    topics: [],
  });
  const [error, setError] = useState(false);
  useEffect(() => {
    let midnight: number;
    const refresh = () => {
      window.clearTimeout(midnight);
      const next = new Date();
      next.setHours(24, 0, 0, 0);
      midnight = window.setTimeout(refresh, Math.max(100, next.getTime() - Date.now()));
      try {
        const now = new Date();
        const today = [
          now.getFullYear(),
          String(now.getMonth() + 1).padStart(2, "0"),
          String(now.getDate()).padStart(2, "0"),
        ].join("-");
        const exams = readPanelPlan(localStorage).exams.filter((item) => {
          if (item.owner && item.owner !== owner) return false;
          const parsed = new Date(item.date + "T00:00:00Z");
          return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === item.date;
        });
        const exam = exams.filter((item) => item.date >= today)
          .sort((a, b) => a.date.localeCompare(b.date))[0];
        setView({
          owner,
          // Compare calendar days, independent of daylight saving transitions.
          ...(exam
            ? { exam, days: (Date.parse(exam.date) - Date.parse(today)) / 86_400_000 }
            : { expired: exams.length > 0 }),
          topics: exam ? readChecklist(localStorage, owner, exam.id) : [],
        });
        setError(false);
      } catch {
        setView({ owner, topics: [] });
        setError(true);
      }
    };
    refresh();
    window.addEventListener(PANEL_PLAN_EVENT, refresh);
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(midnight);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(PANEL_PLAN_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [owner]);

  const exam = view.owner === owner ? view.exam : undefined;
  const topics = view.owner === owner ? view.topics : [];
  const days = view.owner === owner ? view.days : undefined;
  const completed = topics.filter((item) => item.done).length;
  function toggle(id: string, done: boolean) {
    if (!exam) return;
    try {
      const next = readChecklist(localStorage, owner, exam.id).map((item) =>
        item.id === id ? { ...item, done } : item,
      );
      localStorage.setItem(checklistStorageKey(owner, exam.id), JSON.stringify(next));
      setView({ owner, exam, topics: next });
      setError(false);
    } catch {
      setError(true);
    }
  }
  return (
    <div className="editorial-today-plan">
      <section className="paper-card editorial-next-exam" aria-label="Próxima prova">
        <div className="editorial-exam-info">
          <h2 className="study-section-title">Próxima prova</h2>
          {exam ? (
            <>
              <strong className="editorial-countdown" key={exam.date}>
                {days === 0 ? "Hoje" : days === 1 ? "Amanhã" : `Faltam ${days} dias`}
              </strong>
              <p className="font-semibold">{exam.name}</p>
              <p className="editorial-exam-date">
                {new Date(exam.date + "T00:00").toLocaleDateString("pt-BR")}
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">
              {view.owner === owner && view.expired
                ? "As datas cadastradas já passaram."
                : "Nenhuma próxima prova cadastrada."}
            </p>
          )}
          {onOpenChecklist && (
            <button className="quiet-action" onClick={onOpenChecklist}>
              Abrir planejamento
            </button>
          )}
        </div>
        <img
          src="/editorial/a2/calendario.svg"
          width={88}
          height={88}
          className="editorial-plan-art"
          alt=""
        />
      </section>
      <section
        className="paper-card editorial-checklist"
        aria-labelledby="editorial-checklist-heading"
      >
        <header className="flex items-center gap-3">
          <img
            src="/editorial/a2/questoes.svg"
            width={44}
            height={44}
            className="editorial-inline-art"
            alt=""
          />
          <div className="min-w-0">
            <h2 id="editorial-checklist-heading" className="study-section-title">
              Checklist de hoje
            </h2>
            {exam && (
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {completed} de {topics.length} assuntos concluídos
                para {exam.name}
              </p>
            )}
          </div>
        </header>
        {topics.length > 0 && (
          <div className="editorial-plan-progress" aria-hidden="true">
            <span style={{ transform: `scaleX(${completed / topics.length})` }} />
          </div>
        )}
        <ul className="divide-y divide-border">
          {topics.slice(0, 5).map((item) => (
            <li key={item.id}>
              <label className="editorial-checklist-row">
                <input
                  type="checkbox"
                  checked={item.done}
                  onChange={(event) => toggle(item.id, event.target.checked)}
                />
                <span className={item.done ? "line-through text-muted-foreground" : ""}>
                  {item.text}
                </span>
                {item.done && (
                  <span className="editorial-check-done">
                    <Check className="size-4" aria-hidden="true" /> Concluído
                  </span>
                )}
              </label>
            </li>
          ))}
        </ul>
        {!topics.length && (
          <p className="text-sm text-muted-foreground">
            Ainda não há assuntos no checklist da próxima prova.
          </p>
        )}
        {onOpenChecklist && (
          <button className="quiet-action" onClick={onOpenChecklist}>
            {topics.length > 5 ? "Ver todos os assuntos" : "Gerenciar checklist"}
          </button>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            Não foi possível acessar o checklist neste dispositivo.
          </p>
        )}
      </section>
    </div>
  );
}
