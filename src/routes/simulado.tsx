import { PrivateBankStatus } from "@/components/PrivateBankStatus";
import { createFileRoute, type SearchSchemaInput } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, RotateCcw, X } from "lucide-react";
import { SwipeList } from "@/components/SwipeList";
import { isCorrect, useStore, type Question } from "@/lib/store";
import { buildSimulado } from "@/lib/simulado";
import { usePublicBank, pickSimulado, usePublicSimuladoTotal } from "@/lib/public-bank";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { parsePublicSearch } from "@/lib/public-query";
import { SimuladoCards } from "@/components/SimuladoCards";
import { QuestionCard } from "@/components/QuestionCard";
import { FacetPicker } from "@/components/FacetPicker";
import { PublicTagPicker } from "@/components/PublicTagPicker";
import { PUBLIC_TAGS_UNAVAILABLE } from "@/lib/public-tags";

export const Route = createFileRoute("/simulado")({
  head: () => ({
    meta: [
      { title: "Criar simulado — Caderno de Questões" },
      { name: "description", content: "Monte um simulado com questões do seu próprio banco, por área ou assunto." },
      { property: "og:title", content: "Criar simulado" },
      { property: "og:description", content: "Simulados montados a partir das suas questões." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: ({ tags }: { tags?: string[] } & SearchSchemaInput) => ({
    tags: parsePublicSearch({ tags }).tags,
  }),
  component: Simulado,
});

const toggleSelection = (selected: string[], value: string) =>
  selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];

function Simulado() {
  const priv = useStore();
  const pub = usePublicBank({}, false);
  const [busy, setBusy] = useState(false);
  const [unanswered, setUnanswered] = useState(false);
  const { tags } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [bankChoice, setBank] = useState<"privado" | "publico">(tags.length ? "publico" : "privado");
  const bank = tags.length ? "publico" : bankChoice;
  const privateUnavailable = bank === "privado" && priv.bankStatus !== "ready";
  const setTags = (next: string[]) => void navigate({ search: { tags: next } });
  const questions: Question[] = bank === "privado" ? priv.questions : pub.questions;
  const answer = (q: Question, l: string, ms = 0, resp?: string) => (bank === "privado" ? priv.answer(q, l, ms, resp) : void pub.answer(q as never, l, resp, ms).catch(e => toast.error(e.message)));
  const [areas, setAreas] = useState<string[]>([]);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [count, setCount] = useState(10);
  const [exam, setExam] = useState<Question[] | null>(null);
  const [res, setRes] = useState<Record<string, boolean>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  useEffect(() => {
    if (focusHeading.current) {
      heading.current?.focus();
      focusHeading.current = false;
    }
  }, [exam]);

  function selectAreas(next: string[]) {
    setAreas(next);
    setSubjects([]);
  }

  const allAreas = useMemo(() => bank === "publico" ? pub.meta.filter(m => m.kind === "area").map(m => m.value).sort() : [...new Set(questions.map((q) => q.area))].sort(), [questions, bank, pub.meta]);
  const allSubjects = useMemo(
    () => bank === "publico" ? [...new Set(pub.meta.filter(m => m.kind === "subject" && (!areas.length || areas.includes(m.parent))).map(m => m.value))].sort() : [...new Set(questions.filter((q) => !areas.length || areas.includes(q.area)).map((q) => q.subject))].sort(),
    [questions, areas, bank, pub.meta],
  );
  const filters = parsePublicSearch({
    area: areas,
    subject: subjects,
    tags,
    status: unanswered ? 'Não respondidas' : 'Todas',
  });
  const countByTags = bank === 'publico' && tags.length > 0;
  const taggedTotal = usePublicSimuladoTotal(filters, countByTags);
  const available = countByTags ? taggedTotal.data ?? 0 : bank === 'publico' ? pub.meta.filter(m => m.kind === 'subject' && (!areas.length || areas.includes(m.parent)) && (!subjects.length || subjects.includes(m.value))).reduce((n, m) => n + Number(m.n), 0) : buildSimulado(questions, areas, subjects, Infinity).length;
  async function generate() {
    setBusy(true);
    try {
      const rows = bank === 'publico' ? await pickSimulado(filters, count, unanswered) : buildSimulado(questions, areas, subjects, count);
      if (!rows.length) { toast.info('Nenhuma questão disponível para este simulado.'); return; }
      focusHeading.current = true;
      setExam(rows); setRes({}); window.scrollTo(0, 0);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível gerar o simulado.'); } finally { setBusy(false); }
  }

  if (exam) {
    const done = Object.keys(res).length;
    const right = Object.values(res).filter(Boolean).length;
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-4">
          <div className="min-w-0">
            <h1 ref={heading} tabIndex={-1} className="study-title">Simulado</h1>
            <p role="status" className="mt-2 text-sm tabular-nums text-muted-foreground">
              {done}/{exam.length} {exam.length === 1 ? "respondida" : "respondidas"} · {right} {right === 1 ? "acerto" : "acertos"}
              {done === exam.length ? ` · ${Math.round((right / exam.length) * 100)}%` : ""}
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => {
            focusHeading.current = true;
            setExam(null);
            setRes({});
          }}>
            <RotateCcw aria-hidden="true" /> Novo simulado
          </Button>
        </header>
        <SwipeList className="space-y-6">
          {exam.map((q, i) => (
            <div key={q.id}><QuestionCard fresh q={q} index={i + 1} onAnswer={(l, ms, resp) => { answer(q, l, ms, resp); setRes((r) => ({ ...r, [q.id]: isCorrect(q, l) })); }} /></div>
          ))}
        </SwipeList>
        {done === exam.length && <SimuladoCards exam={exam} res={res} />}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="border-b border-border pb-4">
        <h1 ref={heading} tabIndex={-1} className="study-title">Criar simulado</h1>
        <p className="mt-2 text-muted-foreground">Escolha o banco e os temas para praticar.</p>
      </header>

      <div className="grid min-w-0 items-start gap-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:gap-8">
        <section className="min-w-0 space-y-4" aria-labelledby="simulado-questoes">
          <h2 id="simulado-questoes" className="study-section-title">Selecionar questões</h2>
          <div role="group" aria-label="Banco de questões" className="flex flex-wrap border-b border-border">
            {(["privado", "publico"] as const).map((value) => (
              <button key={value} type="button" className="study-toggle" aria-pressed={bank === value}
                onClick={() => {
                  setBank(value);
                  selectAreas([]);
                  if (value === "privado" && tags.length) setTags([]);
                }}>
                {value === "privado" ? "Meu Banco" : "Banco Público"}
              </button>
            ))}
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-2">
            <FacetPicker disabled={privateUnavailable} label="Área" selected={areas} options={allAreas}
              onChange={(value) => selectAreas(toggleSelection(areas, value))} onClear={() => selectAreas([])} />
            <FacetPicker disabled={privateUnavailable} label="Assunto" selected={subjects} options={allSubjects}
              onChange={(value) => setSubjects(toggleSelection(subjects, value))} onClear={() => setSubjects([])} />
          </div>
          {(areas.length > 0 || subjects.length > 0) && (
            <ul aria-label="Área e assunto selecionados" className="flex flex-wrap gap-2">
              {areas.map((value) => (
                <li key={value} className="max-w-full">
                  <button type="button" className="chip chip-active inline-flex min-h-11 items-center gap-2 text-start"
                    aria-label={`Remover área: ${value}`} onClick={() => selectAreas(toggleSelection(areas, value))}>
                    {value} <X className="size-4 shrink-0" aria-hidden="true" />
                  </button>
                </li>
              ))}
              {subjects.map((value) => (
                <li key={value} className="max-w-full">
                  <button type="button" className="chip chip-active inline-flex min-h-11 items-center gap-2 text-start"
                    aria-label={`Remover assunto: ${value}`} onClick={() => setSubjects(toggleSelection(subjects, value))}>
                    {value} <X className="size-4 shrink-0" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {bank === "publico" && (
            <>
              <PublicTagPicker tags={tags} onChange={setTags} areas={areas} subjects={subjects} />
              <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={unanswered} onChange={(e) => setUnanswered(e.target.checked)} />
                Somente não respondidas
              </label>
            </>
          )}
        </section>

        <section className="paper-card min-w-0 space-y-4 p-4 sm:p-6" aria-labelledby="simulado-montar">
          <h2 id="simulado-montar" className="study-section-title">Montar simulado</h2>
          <div className="space-y-1">
            <label htmlFor="exam-count" className="block text-sm text-muted-foreground">Número de questões</label>
            <input id="exam-count" type="number" min={1} disabled={privateUnavailable}
              max={Math.max(1, bank === "publico" ? Math.min(200, available) : available)}
              aria-describedby="exam-availability" className="field w-24 tabular-nums" value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(bank === "publico" ? 200 : available, Number(e.target.value) || 1)))} />
          </div>
          {bank === "privado" && priv.bankStatus !== "ready" ? (
            <div id="exam-availability">
              <PrivateBankStatus status={priv.bankStatus} className="text-sm text-muted-foreground" />
            </div>
          ) : <p id="exam-availability" role="status" className="text-sm text-muted-foreground">
            {countByTags && taggedTotal.isPending ? "Contando questões…" :
              countByTags && taggedTotal.isError ? "A quantidade disponível não pôde ser consultada." :
              `${available.toLocaleString("pt-BR")} ${available === 1 ? "questão disponível" : "questões disponíveis"}`}
          </p>}
          {countByTags && taggedTotal.isError && (
            taggedTotal.error.message === PUBLIC_TAGS_UNAVAILABLE ? (
              <p role="status" className="text-sm text-muted-foreground">{PUBLIC_TAGS_UNAVAILABLE}</p>
            ) : (
              <button type="button" className="quiet-action" onClick={() => void taggedTotal.refetch()}>
                Tentar contar questões novamente
              </button>
            )
          )}
          <Button className="min-h-11" disabled={!available || busy} onClick={() => void generate()}>
            {busy ? "Sorteando…" : "Gerar simulado"} <ArrowRight aria-hidden="true" />
          </Button>
        </section>
      </div>
    </div>
  );
}
