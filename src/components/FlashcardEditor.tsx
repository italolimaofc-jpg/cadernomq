import { useState } from "react";
import { DIFFICULTIES } from "@/lib/store";
import type { CardDraft } from "@/lib/flashcard-json";
import { CardImageField } from "./CardImageField";

/** Editor for a single flashcard (front/back + metadata). Used for manual creation, editing and AI preview. */
export function FlashcardEditor({ initial, onSave, onCancel, saving }: { initial: CardDraft; onSave: (c: CardDraft) => void | Promise<void>; onCancel?: () => void; saving?: boolean }) {
  const [front, setFront] = useState(initial.front);
  const [back, setBack] = useState(initial.back);
  const [area, setArea] = useState(initial.area);
  const [subject, setSubject] = useState(initial.subject);
  const [tags, setTags] = useState(initial.tags.join(", "));
  const [difficulty, setDifficulty] = useState(initial.difficulty ?? "");
  const [image, setImage] = useState<string | null>(initial.image ?? null);
  const [side, setSide] = useState<"front" | "back">(initial.image_side ?? "back");

  function save() {
    if (!front.trim() || !back.trim()) return;
    onSave({
      front: front.trim(),
      back: back.trim(),
      area: area.trim() || "Geral",
      subject: subject.trim() || area.trim() || "Geral",
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      difficulty: difficulty || null,
      image,
      image_side: side,
    });
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Frente (pergunta, termo ou conceito)</span>
        <textarea className="note-box" rows={3} value={front} onChange={(e) => setFront(e.target.value)} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Verso (resposta ou explicação)</span>
        <textarea className="note-box" rows={4} value={back} onChange={(e) => setBack(e.target.value)} />
      </label>
      <CardImageField image={image} side={side} onChange={(i, sd) => { setImage(i); setSide(sd); }} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Disciplina</span>
          <input className="tag-input w-full" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Ex.: Fisiologia" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Assunto</span>
          <input className="tag-input w-full" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ex.: Sistema cardiovascular" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Etiquetas (separadas por vírgula)</span>
          <input className="tag-input w-full" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Ex.: cardiologia, revisão" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Dificuldade</span>
          <select className="tag-input w-full" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
            <option value="">—</option>
            {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-primary" disabled={saving || !front.trim() || !back.trim()} onClick={save}>{saving ? "Salvando…" : "Salvar cartão"}</button>
        {onCancel && <button type="button" className="chip" disabled={saving} onClick={onCancel}>Cancelar</button>}
      </div>
    </div>
  );
}
