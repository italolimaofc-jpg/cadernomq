import { useState } from "react";
import { Button } from "@/components/ui/button";
import { rankReview, type ReviewFilter, type ReviewTopic } from "@/lib/review-ranking";

const modes = ["areas", "subjects"] as const;
const areaLabel = (area?: string) => area || "Sem área";
const subjectLabel = (subject?: string) => subject || "Sem assunto";

export function ReviewPriority({
  rows,
  value,
  onChange,
}: {
  rows: readonly ReviewTopic[];
  value: ReviewFilter;
  onChange: (filter: ReviewFilter) => void;
}) {
  const [mode, setMode] = useState<(typeof modes)[number]>("areas");
  const [expanded, setExpanded] = useState(false);
  const { areas, subjects } = rankReview(rows);
  const ranking = mode === "areas" ? areas : subjects;

  return (
    <section aria-labelledby="review-rank-title" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="review-rank-title" tabIndex={-1} className="study-section-title">
            Prioridades de revisão
          </h2>
          <p className="text-sm text-muted-foreground">Selecione um tema para filtrar a fila.</p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Agrupar ranking">
          {modes.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={m === mode}
              className="study-toggle"
              onClick={() => {
                setMode(m);
                setExpanded(false);
              }}
            >
              {m === "areas" ? "Por área" : "Por assunto"}
            </button>
          ))}
        </div>
      </div>
      {ranking.length ? (
        <>
          <ol className="divide-y divide-border border-y border-border">
            {ranking
              .slice(0, expanded ? ranking.length : 5)
              .map(({ area, subject, count }, index) => (
                <li key={JSON.stringify([area, subject])}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-2 rounded-sm px-1 py-2 text-start text-sm hover:bg-muted aria-pressed:text-primary-text"
                    aria-pressed={value.area === area && value.subject === subject}
                    onClick={() => onChange({ area, subject })}
                  >
                    <span
                      className="shrink-0 text-muted-foreground tabular-nums"
                      aria-hidden="true"
                    >
                      {index + 1}.
                    </span>
                    <span className="min-w-0 flex-1 break-words font-medium">
                      {mode === "areas" ? areaLabel(area) : subjectLabel(subject)}
                      {mode === "subjects" && (
                        <span className="block text-xs text-muted-foreground">
                          {areaLabel(area)}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {count} {count === 1 ? "questão" : "questões"}
                    </span>
                  </button>
                </li>
              ))}
          </ol>
          {ranking.length > 5 && (
            <Button
              variant="ghost"
              className="min-h-10"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "Mostrar menos" : "Ver ranking completo"}
            </Button>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhuma questão pendente neste banco.</p>
      )}
    </section>
  );
}
