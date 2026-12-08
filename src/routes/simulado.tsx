import { createFileRoute, type SearchSchemaInput } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { SwipeList } from "@/components/SwipeList";
import { isCorrect, useStore, type Question } from "@/lib/store";
import { buildSimulado } from "@/lib/simulado";
import { usePublicBank, pickSimulado, usePublicSimuladoTotal } from "@/lib/public-bank";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { parsePublicSearch } from "@/lib/public-query";
import { cn } from "@/lib/utils";
import { SimuladoCards } from "@/components/SimuladoCards";
import { QuestionCard, SubjectFilter } from "@/components/QuestionCard";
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

const toggle = (set: (f: (p: string[]) => string[]) => void) => (s: string) =>
  set((p) => (s === "Todos" ? [] : p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));

function Simulado() {
  const priv = useStore();
  const pub = usePublicBank({}, false);
  const [busy, setBusy] = useState(false);
  const [unanswered, setUnanswered] = useState(false);
  const { tags } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [bankChoice, setBank] = useState<"privado" | "publico">(tags.length ? "publico" : "privado");
  const bank = tags.length ? "publico" : bankChoice;
  const setTags = (next: string[]) => void navigate({ search: { tags: next } });
  const questions: Question[] = bank === "privado" ? priv.questions : pub.questions;
  const answer = (q: Question, l: string, ms = 0, resp?: string) => (bank === "privado" ? priv.answer(q, l, ms, resp) : void pub.answer(q as never, l, resp, ms).catch(e => toast.error(e.message)));
  const [areas, setAreas] = useState<string[]>([]);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [count, setCount] = useState(10);
  const [exam, setExam] = useState<Question[] | null>(null);
  const [res, setRes] = useState<Record<string, boolean>>({});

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
      setExam(rows); setRes({}); window.scrollTo(0, 0);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível gerar o simulado.'); } finally { setBusy(false); }
  }

  if (exam) {
    const done = Object.keys(res).length;
    const right = Object.values(res).filter(Boolean).length;
    return (
      <div className="space-y-6">
        <div className="paper-card flex flex-wrap items-center gap-2 p-3 text-sm">
          <h1 className="font-display text-xl">Simulado</h1>
          <span className="tabular-nums text-muted-foreground">
            {done}/{exam.length} respondidas · {right} acertos
            {done === exam.length ? ` · ${Math.round((right / exam.length) * 100)}%` : ""}
          </span>
          <button className="ml-auto chip" onClick={() => { setExam(null); setRes({}); }}>Novo simulado</button>
        </div>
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
    <div className="space-y-6">
      <h1 className="page-title">Criar simulado</h1>
      <p className="text-muted-foreground">Monte uma prova com questões do seu banco ou do Banco Público. Sem escolha = todas.</p>
      <div className="flex gap-2">
        {(["privado", "publico"] as const).map((b) => <button key={b} className={cn("chip", bank === b && "chip-active")} onClick={() => { setBank(b); setAreas([]); setSubjects([]); if (b === "privado" && tags.length) setTags([]); }}>{b === "privado" ? "Meu Banco" : "Banco Público"}</button>)}
      </div>
      <div className="paper-card space-y-4 p-4 sm:p-6">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Área</p>
        <SubjectFilter subjects={allAreas} multi={areas} onChange={(a) => { toggle(setAreas)(a); setSubjects([]); }} />
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Assunto</p>
        <SubjectFilter subjects={allSubjects} multi={subjects} onChange={toggle(setSubjects)} />
        {bank === "publico" && <PublicTagPicker tags={tags} onChange={setTags} areas={areas} subjects={subjects} />}
        <label className="flex flex-wrap items-center gap-2 text-sm">
          Número de questões
          <input type="number" min={1} max={Math.max(1, bank === "publico" ? Math.min(200, available) : available)} className="tag-input w-20" value={count} onChange={(e) => setCount(Math.min(bank === "publico" ? 200 : available, Math.max(1, Number(e.target.value) || 1)))} />
          {countByTags && taggedTotal.isPending
            ? <span role="status" className="text-muted-foreground">Contando questões…</span>
            : (!countByTags || !taggedTotal.isError) && <span className="text-muted-foreground">({available} disponíveis)</span>}
        </label>
        {bank === 'publico' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={unanswered} onChange={e => setUnanswered(e.target.checked)} />Somente não respondidas</label>}
        {countByTags && taggedTotal.isError && (
          taggedTotal.error.message === PUBLIC_TAGS_UNAVAILABLE ? (
            <p role="status" className="text-sm text-muted-foreground">{PUBLIC_TAGS_UNAVAILABLE}</p>
          ) : (
            <button type="button" className="chip" onClick={() => void taggedTotal.refetch()}>
              Tentar contar questões novamente
            </button>
          )
        )}
        <Button disabled={!available || busy} onClick={() => void generate()}>{busy ? 'Sorteando…' : 'Gerar simulado'}</Button>
      </div>
    </div>
  );
}
