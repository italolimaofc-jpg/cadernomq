import { LoadingBlock } from "@/components/ui/skeleton";
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { rankReview, type ReviewTopic } from "@/lib/review-ranking";

type Bank = "privado" | "publico";
type LoadStatus = "loading" | "error" | "ready";

const optionValue = (value: string) => JSON.stringify(value);

export function DashboardErrorCards({ bank, rows, status, onRetry }: {
  bank: Bank;
  rows: readonly ReviewTopic[];
  status: LoadStatus;
  onRetry?: () => void;
}) {
  const [areaKey, setAreaKey] = useState("");
  const [subjectKey, setSubjectKey] = useState("");
  const ranked = useMemo(() => rankReview(rows), [rows]);
  const area = ranked.areas.find(r => r.area !== undefined && optionValue(r.area) === areaKey)?.area;
  const available = ranked.subjects.filter(r => area !== undefined && r.area === area && r.subject !== undefined);
  const subject = available.find(r => r.subject !== undefined && optionValue(r.subject) === subjectKey)?.subject;
  const included = ranked.subjects.filter(r => (area === undefined || r.area === area) && (subject === undefined || r.subject === subject));
  const total = included.reduce((n, r) => n + r.count, 0);
  const bankName = bank === "publico" ? "Banco Público" : "Meu Banco";

  return <section className="paper-card min-w-0 space-y-3 p-4" aria-labelledby="dashboard-error-cards">
    <div>
      <h3 id="dashboard-error-cards" className="font-semibold">Criar flashcards dos seus erros</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Abra uma questão da fila do {bankName} e use “Gerar flashcard”. Edite a frente e o verso e salve no baralho que preferir.
      </p>
    </div>
    {status === "loading" ? <LoadingBlock kind="filters" label="Carregando seus erros…" />
      : status === "error" ? <p role="alert" className="text-sm text-muted-foreground">
          Não foi possível carregar a fila.{" "}
          {onRetry && <Button variant="outline" className="min-h-10" onClick={onRetry}>Tentar novamente</Button>}
        </p>
      : !ranked.areas.length ? <p className="text-sm text-muted-foreground">Nenhuma questão pendente de revisão neste banco.</p>
      : <>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-sm">Área
            <select className="field min-h-10 w-full min-w-0" value={area === undefined ? "" : optionValue(area)} onChange={event => {
              setAreaKey(event.target.value);
              setSubjectKey("");
            }}>
              <option value="">Todas as áreas</option>
              {ranked.areas.flatMap(r => r.area === undefined ? [] : [
                <option key={r.area} value={optionValue(r.area)}>{r.area || "Sem área"} ({r.count})</option>,
              ])}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-sm">Assunto
            <select className="field min-h-10 w-full min-w-0" disabled={area === undefined}
              value={subject === undefined ? "" : optionValue(subject)} onChange={event => setSubjectKey(event.target.value)}>
              <option value="">{area === undefined ? "Escolha uma área primeiro" : "Todos os assuntos"}</option>
              {available.flatMap(r => r.subject === undefined ? [] : [
                <option key={r.subject} value={optionValue(r.subject)}>{r.subject || "Sem assunto"} ({r.count})</option>,
              ])}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild className="min-h-10">
            <Link to="/erros" search={{ bank, area, subject }}>
              Abrir questões <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
          <p className="text-sm text-muted-foreground" aria-live="polite">{total} {total === 1 ? "questão para revisar" : "questões para revisar"}</p>
        </div>
      </>}
    <p className="text-xs text-muted-foreground">Só o que você salvar vira cartão. Quando vencer, ele aparece em “Estudar hoje”.</p>
  </section>;
}
