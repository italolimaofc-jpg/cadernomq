import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { parseQuestionsJson, TF_OPTIONS } from "@/lib/json-import";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ImagePicker } from "@/components/ImagePicker";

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
  const [tf, setTf] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const jsonInput = useRef<HTMLInputElement>(null);
  const subjects = [...new Set(questions.map((q) => q.subject))].sort();
  const areas = [...new Set(questions.map((q) => q.area))].sort();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const options = tf ? TF_OPTIONS : opts.map((t, i) => ({ letter: LETTERS[i]!, text: t.trim() })).filter((o) => o.text);
    if (!statement.trim() || options.length < 2) { toast.error("Preencha o enunciado e pelo menos 2 alternativas."); return; }
    if (!options.some((o) => o.letter === answer)) { toast.error(tf ? "Marque Verdadeiro ou Falso." : "A resposta correta precisa ter texto."); return; }
    setSaving(true);
    try {
      await addQuestions(
        [{ area: area.trim() || "Geral", subject: subject.trim() || area.trim() || "Geral", statement: statement.trim(), options, answer, explanation: explanation.trim() || null, images }],
        "Adicionadas manualmente",
      );
      toast.success("Questão adicionada");
      setStatement(""); setOpts(["", "", "", ""]); setExplanation(""); setImages([]); setAnswer(tf ? "C" : "A");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  async function onJson(file: File) {
    setSaving(true);
    try {
      const qs = parseQuestionsJson(await file.text());
      await addQuestions(qs, file.name);
      toast.success(`${qs.length} questões adicionadas`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar");
    } finally {
      setSaving(false);
      if (jsonInput.current) jsonInput.current.value = "";
    }
  }

  return (
    <form onSubmit={save} className="mx-auto max-w-2xl space-y-6">
      <h1 className="font-display text-5xl">Adicionar questão</h1>
      <div className="paper-card space-y-3 p-6">
        <p className="font-display text-2xl">Importar arquivo JSON</p>
        <p className="text-sm text-muted-foreground">Uma lista de questões com enunciado, alternativas, resposta (letra), área, assunto e explicação opcional.</p>
        <pre className="overflow-x-auto rounded bg-muted p-3 text-xs text-muted-foreground">{`[{ "area": "Cardiologia", "assunto": "Hipertensão arterial",
   "enunciado": "Qual…?", "alternativas": ["…", "…", "…"],
   "resposta": "B", "explicacao": "…",
   "imagens": ["https://…/ecg.png"] },
 { "tipo": "certo_errado", "enunciado": "A afirmação…", "resposta": "C" }]`}</pre>
        <input ref={jsonInput} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && onJson(e.target.files[0])} />
        <button type="button" className="btn-primary" disabled={saving} onClick={() => jsonInput.current?.click()}>{saving ? "Importando…" : "Enviar JSON"}</button>
      </div>
      <p className="font-display text-2xl">Ou cadastre manualmente</p>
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
        <div>
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Imagens (opcional)</span>
          <ImagePicker images={images} onChange={setImages} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cn("chip", !tf && "chip-active")} onClick={() => { setTf(false); setAnswer("A"); }}>Múltipla escolha</button>
          <button type="button" className={cn("chip", tf && "chip-active")} onClick={() => { setTf(true); setAnswer("C"); }}>Certo ou Errado</button>
        </div>
        {tf ? (
          <div className="space-y-2">
            <span className="block text-xs uppercase tracking-widest text-muted-foreground">Resposta correta</span>
            <div className="flex gap-2">
              {TF_OPTIONS.map((o) => (
                <button key={o.letter} type="button" onClick={() => setAnswer(o.letter)} className={cn("chip", answer === o.letter && "chip-active")}>{o.text}</button>
              ))}
            </div>
          </div>
        ) : (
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
        )}
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Explicação (opcional)</span>
          <textarea className="note-box" rows={3} value={explanation} onChange={(e) => setExplanation(e.target.value)} />
        </label>
        <button className="btn-primary" disabled={saving}>{saving ? "Salvando…" : "Salvar questão"}</button>
      </div>
    </form>
  );
}
