import { LoadingBlock } from "@/components/ui/skeleton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { QuestionComment } from "@/components/QuestionComment";
import { QuestionCommentContent } from "@/components/QuestionCommentContent";
import { RichMessage } from "@/components/RichMessage";
import { Button } from "@/components/ui/button";
import {
  DailyQuestionError, readDailyQuestion, submitDailyQuestion, type DailyChallenge,
} from "@/lib/daily-question";
import { publicReviewKey } from "@/lib/public-review";
import { dashboardPublicEventsKey } from "@/lib/use-dashboard-public-events";

const dailyKey = (owner: string) => ["daily-question", owner] as const;

export function DailyQuestionCard({ owner }: { owner: string }) {
  const client = useQueryClient();
  const heading = useId();
  const query = useQuery({
    queryKey: dailyKey(owner),
    queryFn: ({ signal }) => readDailyQuestion(owner, signal),
    staleTime: 45_000,
    refetchOnWindowFocus: "always",
    retry: false,
  });
  const expiry = query.data?.expires_at;
  const { refetch } = query;
  useEffect(() => {
    if (!expiry) return;
    // The server, not the browser clock, decides on which day a submission belongs.
    const wait = Math.max(600, Date.parse(expiry) - Date.now() + 350);
    const timer = window.setTimeout(() => void refetch(), Math.min(wait, 86_400_700));
    return () => window.clearTimeout(timer);
  }, [expiry, owner, refetch]);

  if (query.data === null && !query.isError) return null;
  const challenge = query.data;
  const title = challenge?.question ? [challenge.question.area, challenge.question.subject]
    .filter((value, i, all) => !!value && all.indexOf(value) === i).join(" · ") : "";
  return (
    <section className="paper-card daily-question-card min-w-0 space-y-4 px-4 py-4 sm:px-5" aria-labelledby={heading}>
      <header className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary-text">
          <CalendarDays className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id={heading} className="text-lg font-semibold leading-tight">Questão do dia</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {title && `${title} · `}Banco Público
          </p>
        </div>
      </header>
      {query.isPending ? <LoadingBlock kind="daily" label="Carregando a questão do dia…" />
        : query.isError && !challenge ? <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-muted-foreground">Não foi possível carregar a questão do dia.</p>
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>Tentar novamente</Button>
        </div> : !challenge?.question ? <p className="text-sm text-muted-foreground">Ainda não há uma questão disponível hoje.</p>
        : <DailyQuestionForm
          key={`${owner}:${challenge.day}:${challenge.question.id}`}
          challenge={challenge}
          onSave={async (selected) => {
            try {
              const saved = await submitDailyQuestion(owner, challenge, selected);
              await client.cancelQueries({ queryKey: dailyKey(owner), exact: true });
              client.setQueryData<DailyChallenge | null>(dailyKey(owner), (current) => current && current.day > saved.day ? current : saved);
              const keys = [
                dashboardPublicEventsKey(owner), publicReviewKey(owner), ["public-navigation", owner], ["public-stats", owner],
              ];
              keys.forEach((queryKey) => void client.invalidateQueries({ queryKey }));
              void client.invalidateQueries({ queryKey: ["public-page", owner], refetchType: "none" });
            } catch (error) {
              if (error instanceof DailyQuestionError && error.code === "22023") void refetch();
              throw error;
            }
          }}
        />}
    </section>
  );
}

function DailyQuestionForm({ challenge, onSave }: {
  challenge: DailyChallenge;
  onSave: (selected: string) => Promise<void>;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const savingRef = useRef(false);
  const group = useId();
  const { question, response } = challenge;
  const explanation = response?.explanation?.trim() ? response.explanation : null;
  if (!question) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected || response || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setMessage(null);
    try {
      await onSave(selected);
    } catch (error) {
      setMessage(error instanceof DailyQuestionError ? error.message : "Não foi possível confirmar a resposta. Tente novamente.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <form className="min-w-0 space-y-4" onSubmit={(e) => void submit(e)}>
      <div id={`${group}-statement`} className="min-w-0 break-words text-sm font-medium sm:text-base">
        <RichMessage text={question.statement} />
      </div>
      <fieldset aria-labelledby={`${group}-statement`} disabled={saving || !!response}
        className="min-w-0 space-y-2">
        {question.options.map((option, i) => {
          const letter = String.fromCharCode(65 + i);
          const checked = (response?.selected ?? selected) === letter;
          const correct = response?.correct === letter;
          const wrong = !!response && checked && !correct;
          return (
            <label key={letter} className={`flex min-h-11 min-w-0 items-start gap-2.5 rounded-lg border px-2.5 py-2.5 text-sm leading-5 sm:px-3 ${correct
              ? "border-emerald-500/60 bg-emerald-500/10" : wrong || (checked && !response)
                ? "border-primary bg-primary/10" : "border-border bg-muted/20"} ${!saving && !response ? "cursor-pointer hover:bg-muted/60" : ""}`}>
              <input name={group} type="radio" value={letter} checked={checked}
                onChange={() => setSelected(letter)}
                className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              />
              <span className="shrink-0 font-semibold">{letter})</span>
              <span className="min-w-0 flex-1 whitespace-pre-line break-words">{option}</span>
              {correct && <span className="shrink-0 text-xs font-semibold text-emerald-300"><span aria-hidden="true">✓ </span>Correta</span>}
              {wrong && <span className="shrink-0 text-xs font-semibold text-primary-text"><span aria-hidden="true">× </span>Sua resposta</span>}
            </label>
          );
        })}
      </fieldset>
      {message && !response && <p role="alert" className="text-sm text-primary-text">{message}</p>}
      {response ? <div className="min-w-0 space-y-3 border-t border-border pt-4">
        <p role="status" className={`flex items-center gap-1.5 text-sm font-semibold ${response.is_correct ? "text-emerald-300" : "text-primary-text"}`}>
          {response.is_correct ? <><Check className="size-4" aria-hidden="true" /> Você acertou</>
            : <><X className="size-4" aria-hidden="true" /> Resposta incorreta · Gabarito: {response.correct}</>}
        </p>
        {explanation && <QuestionComment>{() => (
          <QuestionCommentContent text={explanation} embedded />
        )}</QuestionComment>}
        <p className="text-xs text-muted-foreground">Resposta registrada no seu histórico.</p>
      </div> : <div className="space-y-2">
        <Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={!selected || saving}>
          {saving ? "Enviando…" : "Enviar resposta"}
        </Button>
        <p className="text-xs text-muted-foreground">A questão muda à meia-noite (horário de Brasília).</p>
      </div>}
    </form>
  );
}
