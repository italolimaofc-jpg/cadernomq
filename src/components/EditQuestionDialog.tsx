import { useEffect, useState } from "react";
import { registerNativeBack } from "@/lib/native-back";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DIFFICULTIES, questionType, useStore, type Question } from "@/lib/store";
import { InsertTableButton } from "@/components/RichText";
import { ImagePicker } from "@/components/ImagePicker";
import { blankFor, buildOptions, TypeFields } from "@/components/TypeFields";
import { validateQuestion, type DraftType } from "@/lib/validate";

export function EditQuestionDialog({ q, onClose }: { q: Question; onClose: () => void }) {
  const { updateQuestions } = useStore();
  const initType = questionType(q) as DraftType;
  const [area, setArea] = useState(q.area);
  const [subject, setSubject] = useState(q.subject);
  const [statement, setStatement] = useState(q.statement);
  const [tipo, setTipo] = useState<DraftType>(initType);
  const [texts, setTexts] = useState<string[]>(initType === "Fechadas" || initType === "V/F" ? q.options.map((o) => o.text) : blankFor(initType).texts);
  const [answer, setAnswer] = useState(q.answer ?? blankFor(initType).answer);
  const [explanation, setExplanation] = useState(q.explanation ?? "");
  const [difficulty, setDifficulty] = useState(q.difficulty ?? "");
  const [images, setImages] = useState(q.images);
  const [saving, setSaving] = useState(false);
  useEffect(() => registerNativeBack(() => { if (!saving) onClose(); }), [onClose, saving]);

  async function save() {
    const built = buildOptions(tipo, texts, answer);
    const err = validateQuestion({ area, subject: subject.trim() || area.trim() || "Geral", statement, options: built.options, answer: built.answer ?? "", tipo, ano: "", explanation } as never);
    if (err) { toast.error(err); return; }
    setSaving(true);
    try {
      await updateQuestions([q.id], {
        area: area.trim() || "Geral", subject: subject.trim() || area.trim() || "Geral", statement: statement.trim(),
        options: built.options, answer: built.answer || null, explanation: explanation.trim() || null, images, difficulty: difficulty || null,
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
          <Field label="Enunciado"><textarea className="note-box" rows={5} value={statement} onChange={(e) => setStatement(e.target.value)} /><InsertTableButton lists onInsert={(t) => setStatement((v) => v + t)} /></Field>
          <Field label="Imagens"><ImagePicker images={images} onChange={setImages} /></Field>
          <Field label="Tipo e resposta">
            <TypeFields tipo={tipo} onTipo={setTipo} texts={texts} onTexts={setTexts} answer={answer} onAnswer={setAnswer} />
          </Field>
          <Field label={tipo === "Discursivas" ? "Resposta modelo" : "Explicação"}><textarea className="note-box" rows={3} value={explanation} onChange={(e) => setExplanation(e.target.value)} /><InsertTableButton onInsert={(t) => setExplanation((v) => v + t)} /></Field>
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
