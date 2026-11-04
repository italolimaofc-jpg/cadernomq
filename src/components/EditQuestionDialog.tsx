import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DIFFICULTIES, useStore, type Question } from "@/lib/store";
import { ImagePicker } from "@/components/ImagePicker";
import { cn } from "@/lib/utils";

export function EditQuestionDialog({ q, onClose }: { q: Question; onClose: () => void }) {
  const { updateQuestions } = useStore();
  const [area, setArea] = useState(q.area);
  const [subject, setSubject] = useState(q.subject);
  const [statement, setStatement] = useState(q.statement);
  const [options, setOptions] = useState(q.options);
  const [answer, setAnswer] = useState(q.answer ?? "");
  const [explanation, setExplanation] = useState(q.explanation ?? "");
  const [difficulty, setDifficulty] = useState(q.difficulty ?? "");
  const [images, setImages] = useState(q.images);
  const [saving, setSaving] = useState(false);

  async function save() {
    const opts = options.filter((o) => o.text.trim());
    if (!statement.trim() || (q.options.length >= 2 && opts.length < 2)) { toast.error("Preencha o enunciado e pelo menos 2 alternativas."); return; }
    setSaving(true);
    try {
      await updateQuestions([q.id], {
        area: area.trim() || "Geral", subject: subject.trim() || area.trim() || "Geral", statement: statement.trim(),
        options: opts, answer: answer || null, explanation: explanation.trim() || null, images, difficulty: difficulty || null,
      });
      toast.success("Questão atualizada");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao salvar");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle className="font-display text-3xl">Editar questão</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Área"><input className="tag-input w-full" value={area} onChange={(e) => setArea(e.target.value)} /></Field>
            <Field label="Assunto"><input className="tag-input w-full" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
          </div>
          <Field label="Dificuldade">
            <select className="tag-input w-full bg-transparent" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="">Não definida</option>
              {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </Field>
          <Field label="Enunciado"><textarea className="note-box" rows={5} value={statement} onChange={(e) => setStatement(e.target.value)} /></Field>
          <Field label="Imagens"><ImagePicker images={images} onChange={setImages} /></Field>
          <Field label="Alternativas (marque a correta)">
            <div className="space-y-2">
              {options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <button type="button" onClick={() => setAnswer(o.letter)} className={cn("chip", answer === o.letter && "chip-active")}>{o.letter}</button>
                  <input className="tag-input flex-1" value={o.text} onChange={(e) => setOptions(options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                </div>
              ))}
            </div>
          </Field>
          <Field label="Explicação"><textarea className="note-box" rows={3} value={explanation} onChange={(e) => setExplanation(e.target.value)} /></Field>
          <div className="flex justify-end gap-2">
            <button className="chip" onClick={onClose}>Cancelar</button>
            <button className="btn-primary" disabled={saving} onClick={save}>{saving ? "Salvando…" : "Salvar"}</button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
