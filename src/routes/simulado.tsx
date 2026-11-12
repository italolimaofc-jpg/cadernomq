import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { SwipeList } from "@/components/SwipeList";
import { isCorrect, useStore, type Question } from "@/lib/store";
import { buildSimulado } from "@/lib/simulado";
import { usePublicBank } from "@/lib/public-bank";
import { cn } from "@/lib/utils";
import { SimuladoCards } from "@/components/SimuladoCards";
import { QuestionCard, SubjectFilter } from "@/components/QuestionCard";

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
  component: Simulado,
});

const toggle = (set: (f: (p: string[]) => string[]) => void) => (s: string) =>
  set((p) => (s === "Todos" ? [] : p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));

function Simulado() {
  const priv = useStore();
  const pub = usePublicBank();
  const [bank, setBank] = useState<"privado" | "publico">("privado");
  const questions: Question[] = bank === "privado" ? priv.questions : pub.questions;
  const answer = (q: Question, l: string, ms = 0, resp?: string) => (bank === "privado" ? priv.answer(q, l, ms, resp) : void pub.answer(q as never, l, resp));
  const [areas, setAreas] = useState<string[]>([]);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [count, setCount] = useState(10);
  const [exam, setExam] = useState<Question[] | null>(null);
  const [res, setRes] = useState<Record<string, boolean>>({});

  const allAreas = useMemo(() => [...new Set(questions.map((q) => q.area))].sort(), [questions]);
  const allSubjects = useMemo(
    () => [...new Set(questions.filter((q) => !areas.length || areas.includes(q.area)).map((q) => q.subject))].sort(),
    [questions, areas],
  );
  const available = buildSimulado(questions, areas, subjects, Infinity).length;

  if (exam) {
    const done = Object.keys(res).length;
    const right = Object.values(res).filter(Boolean).length;
    return (
      <div className="space-y-6">
        <div className="paper-card sticky top-2 z-20 flex flex-wrap items-center gap-3 p-4 text-sm">
          <span className="font-display text-2xl">Simulado</span>
          <span className="text-muted-foreground">{done}/{exam.length} respondidas · {right} acertos{done === exam.length ? ` · ${Math.round((right / exam.length) * 100)}%` : ""}</span>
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
      <h1 className="font-display text-5xl">Criar simulado</h1>
      <p className="text-muted-foreground">Monte uma prova com questões do seu banco ou do Banco Público. Sem escolha = todas.</p>
      <div className="flex gap-2">
        {(["privado", "publico"] as const).map((b) => <button key={b} className={cn("chip", bank === b && "chip-active")} onClick={() => { setBank(b); setAreas([]); setSubjects([]); }}>{b === "privado" ? "Meu Banco" : "Banco Público"}</button>)}
      </div>
      <div className="paper-card space-y-4 p-6">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Área</p>
        <SubjectFilter subjects={allAreas} multi={areas} onChange={(a) => { toggle(setAreas)(a); setSubjects([]); }} />
        <p className="text-xs uppercase tracking-widest text-muted-foreground">Assunto</p>
        <SubjectFilter subjects={allSubjects} multi={subjects} onChange={toggle(setSubjects)} />
        <label className="flex items-center gap-3 text-sm">
          Número de questões
          <input type="number" min={1} max={Math.max(1, available)} className="tag-input w-20" value={count} onChange={(e) => setCount(Math.max(1, Number(e.target.value) || 1))} />
          <span className="text-muted-foreground">({available} disponíveis)</span>
        </label>
        <button className="btn-primary" disabled={!available} onClick={() => { setExam(buildSimulado(questions, areas, subjects, count)); setRes({}); window.scrollTo(0, 0); }}>
          Gerar simulado
        </button>
      </div>
    </div>
  );
}
