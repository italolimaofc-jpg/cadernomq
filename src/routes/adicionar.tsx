import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { parseQuestionsJson } from "@/lib/json-import";
import { validateQuestion, type DraftType } from "@/lib/validate";
import { blankFor, buildOptions, TypeFields } from "@/components/TypeFields";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { ImagePicker } from "@/components/ImagePicker";
import PROMPT from "@/assets/prompt-json-import.txt?raw";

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

function Adicionar() {
  const { addQuestions, questions } = useStore();
  const [subject, setSubject] = useState("");
  const [area, setArea] = useState("");
  const [statement, setStatement] = useState("");
  const [tipo, setTipo] = useState<DraftType>("Fechadas");
  const [opts, setOpts] = useState<string[]>(blankFor("Fechadas").texts);
  const [answer, setAnswer] = useState("A");
  const [explanation, setExplanation] = useState("");
  const [saving, setSaving] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const jsonInput = useRef<HTMLInputElement>(null);
  const subjects = [...new Set(questions.map((q) => q.subject))].sort();
  const areas = [...new Set(questions.map((q) => q.area))].sort();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const built = buildOptions(tipo, opts, answer);
    const err = validateQuestion({ statement, subject: subject || area || "Geral", options: built.options, answer: built.answer ?? "", tipo });
    if (err) { toast.error(err); return; }
    const { options } = built;
    setSaving(true);
    try {
      await addQuestions(
        [{ area: area.trim() || "Geral", subject: subject.trim() || area.trim() || "Geral", statement: statement.trim(), options, answer: built.answer, explanation: explanation.trim() || null, images }],
        "Adicionadas manualmente",
      );
      toast.success("Questão adicionada");
      setStatement(""); setExplanation(""); setImages([]); const b = blankFor(tipo); setOpts(b.texts); setAnswer(b.answer);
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
 { "tipo": "certo_errado", "enunciado": "A afirmação…", "resposta": "C" },
 { "tipo": "vf", "enunciado": "Julgue:", "afirmacoes": ["…", "…", "…", "…"], "resposta": "VFVF" },
 { "tipo": "discursiva", "enunciado": "Explique…", "resposta_modelo": "…" }]`}</pre>
        <input ref={jsonInput} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && onJson(e.target.files[0])} />
        <button type="button" className="btn-primary" disabled={saving} onClick={() => jsonInput.current?.click()}>{saving ? "Importando…" : "Enviar JSON"}</button>
      </div>
      <div className="paper-card space-y-3 p-6">
        <div className="flex items-center justify-between gap-3">
          <p className="font-display text-2xl">Prompt para gerar o JSON com IA</p>
          <button type="button" className="chip" onClick={() => navigator.clipboard.writeText(PROMPT).then(() => toast.success("Prompt copiado"), () => toast.error("Não foi possível copiar"))}>Copiar prompt</button>
        </div>
        <p className="text-sm text-muted-foreground">1. Copie o prompt. 2. Cole numa IA junto com o PDF. 3. Salve a resposta como arquivo .json. 4. Envie acima. Prefira lotes de até 30 questões.</p>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-xs text-muted-foreground">{PROMPT}</pre>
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
        <TypeFields tipo={tipo} onTipo={setTipo} texts={opts} onTexts={setOpts} answer={answer} onAnswer={setAnswer} />
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">{tipo === "Discursivas" ? "Resposta modelo" : "Explicação (opcional)"}</span>
          <textarea className="note-box" rows={3} value={explanation} onChange={(e) => setExplanation(e.target.value)} />
        </label>
        <button className="btn-primary" disabled={saving}>{saving ? "Salvando…" : "Salvar questão"}</button>
      </div>
    </form>
  );
}
