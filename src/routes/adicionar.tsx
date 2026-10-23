import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/adicionar")({
  head: () => ({
    meta: [
      { title: "Adicionar questão — Caderno de Questões" },
      { name: "description", content: "Cadastre questões manualmente no seu caderno." },
      { property: "og:title", content: "Adicionar questão — Caderno de Questões" },
      { property: "og:description", content: "Cadastre questões manualmente." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Adicionar,
});

const LETTERS = ["A", "B", "C", "D", "E"];

function Adicionar() {
  const { addQuestions, questions } = useStore();
  const [subject, setSubject] = useState("");
  const [area, setArea] = useState("");
  const [statement, setStatement] = useState("");
  const [opts, setOpts] = useState<string[]>(["", "", "", ""]);
  const [answer, setAnswer] = useState("A");
  const [explanation, setExplanation] = useState("");
  const [saving, setSaving] = useState(false);
  const subjects = [...new Set(questions.map((q) => q.subject))].sort();
  const areas = [...new Set(questions.map((q) => q.area))].sort();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const options = opts.map((t, i) => ({ letter: LETTERS[i]!, text: t.trim() })).filter((o) => o.text);
    if (!statement.trim() || options.length < 2) { toast.error("Preencha o enunciado e pelo menos 2 alternativas."); return; }
    if (!options.some((o) => o.letter === answer)) { toast.error("A resposta correta precisa ter texto."); return; }
    setSaving(true);
    try {
      await addQuestions(
        [{ area: area.trim() || "Geral", subject: subject.trim() || area.trim() || "Geral", statement: statement.trim(), options, answer, explanation: explanation.trim() || null }],
        "Adicionadas manualmente",
      );
      toast.success("Questão adicionada");
      setStatement(""); setOpts(["", "", "", ""]); setExplanation(""); setAnswer("A");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="mx-auto max-w-2xl space-y-6">
      <h1 className="font-display text-5xl">Adicionar questão</h1>
      <div className="paper-card space-y-5 p-6">
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Área</span>
          <input className="tag-input w-full" list="areas" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Ex.: Cardiologia" />
          <datalist id="areas">{areas.map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Assunto</span>
          <input className="tag-input w-full" list="subjects" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ex.: Hipertensão arterial" />
          <datalist id="subjects">{subjects.map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Enunciado</span>
          <textarea className="note-box" rows={5} value={statement} onChange={(e) => setStatement(e.target.value)} />
        </label>
        <div className="space-y-2">
          <span className="block text-xs uppercase tracking-widest text-muted-foreground">Alternativas (marque a correta)</span>
          {opts.map((t, i) => (
            <div key={i} className="flex items-center gap-2">
              <button type="button" onClick={() => setAnswer(LETTERS[i]!)} className={cn("chip", answer === LETTERS[i] && "chip-active")} aria-label={`Marcar ${LETTERS[i]} como correta`}>
                {LETTERS[i]}
              </button>
              <input className="tag-input flex-1" value={t} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} />
            </div>
          ))}
          {opts.length < 5 && (
            <button type="button" className="text-sm text-muted-foreground hover:text-primary" onClick={() => setOpts([...opts, ""])}>+ alternativa</button>
          )}
        </div>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Explicação (opcional)</span>
          <textarea className="note-box" rows={3} value={explanation} onChange={(e) => setExplanation(e.target.value)} />
        </label>
        <button className="btn-primary" disabled={saving}>{saving ? "Salvando…" : "Salvar questão"}</button>
      </div>
    </form>
  );
}
