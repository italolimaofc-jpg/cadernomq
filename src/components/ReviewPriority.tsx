import { useState } from "react";
import { Button } from "@/components/ui/button";
import { rankReview, type ReviewFilter, type ReviewTopic } from "@/lib/review-ranking";
import { cn } from "@/lib/utils";

const modes = ["areas", "subjects"] as const;
const areaLabel = (area?: string) => area || "Sem área";
const subjectLabel = (subject?: string) => subject || "Sem assunto";

export function ReviewPriority({ rows, value, onChange }: {
  rows: readonly ReviewTopic[];
  value: ReviewFilter;
  onChange: (filter: ReviewFilter) => void;
}) {
  const [mode, setMode] = useState<(typeof modes)[number]>("areas");
  const [expanded, setExpanded] = useState(false);
  const { areas, subjects } = rankReview(rows);
  const ranking = mode === "areas" ? areas : subjects;

  return (
    <section aria-labelledby="review-rank-title" className="paper-card min-w-0 space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="review-rank-title" className="font-display text-xl">Prioridades de revisão</h2>
          <p className="text-sm text-muted-foreground">Questões ainda na fila do banco selecionado. Toque num tema para praticá-lo.</p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Agrupar ranking">
          {modes.map((m) => (
            <button key={m} type="button" aria-pressed={m === mode} className={cn("chip min-h-10", m === mode && "chip-active")} onClick={() => { setMode(m); setExpanded(false); }}>
              {m === "areas" ? "Por área" : "Por assunto"}
            </button>
          ))}
        </div>
      </div>
      {ranking.length ? (
        <>
          <ol className="space-y-1">
            {ranking.slice(0, expanded ? ranking.length : 5).map(({ area, subject, count }, index) => (
              <li key={JSON.stringify([area, subject])}>
                <button type="button" className="flex min-h-10 w-full items-center gap-3 rounded-md border border-border px-3 py-2 text-left text-sm hover:bg-muted aria-pressed:border-primary"
                  aria-pressed={value.area === area && value.subject === subject}
                  onClick={() => onChange({ area, subject })}>
                  <span className="shrink-0 text-muted-foreground tabular-nums" aria-hidden="true">{index + 1}.</span>
                  <span className="min-w-0 flex-1 break-words font-medium">
                    {mode === "areas" ? areaLabel(area) : subjectLabel(subject)}
                    {mode === "subjects" && <span className="block text-xs text-muted-foreground">{areaLabel(area)}</span>}
                  </span>
                  <span className="shrink-0 tabular-nums">{count} {count === 1 ? "questão" : "questões"}</span>
                </button>
              </li>
            ))}
          </ol>
          {ranking.length > 5 && (
            <Button variant="ghost" className="min-h-10" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Mostrar menos" : "Ver ranking completo"}
            </Button>
          )}
        </>
      ) : <p className="text-sm text-muted-foreground">Nenhuma questão pendente neste banco.</p>}
    </section>
  );
}
