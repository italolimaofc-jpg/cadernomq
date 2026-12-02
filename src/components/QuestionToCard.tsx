import { useState } from "react";
import { toast } from "sonner";
import { useFlashcards } from "@/lib/flashcards";
import { resolveImage } from "@/lib/images";
import { CardImageField } from "./CardImageField";

type Src = { area: string; subject: string; statement: string; options: { letter: string; text: string }[]; answer: string; explanation: string; images?: string[] };

/** Builds a flashcard from question text locally (no AI cost) and saves it to a chosen deck. */
export function QuestionToCard({ src, onClose }: { src: Src; onClose: () => void }) {
  const { decks, createDeck, addCards } = useFlashcards();
  const correct = src.options.find((o) => o.letter.toUpperCase() === src.answer.toUpperCase());
  const ans = correct ? `${correct.letter}) ${correct.text}` : src.answer ? `Resposta: ${src.answer}` : "";
  const [front, setFront] = useState(src.statement);
  const [back, setBack] = useState([ans, src.explanation].filter(Boolean).join("\n\n"));
  const [deck, setDeck] = useState(decks[0]?.id ?? "new");
  const [name, setName] = useState(src.subject || "Banco Público");
  const [busy, setBusy] = useState(false);
  const [image, setImage] = useState<string | null>(src.images?.[0] ?? null);
  const [side, setSide] = useState<"front" | "back">("front");
  const inp = "w-full rounded border border-border bg-card px-2 py-1.5 text-sm";
  async function save(): Promise<void> {
    if (!front.trim() || !back.trim()) { toast.error("Preencha frente e verso."); return undefined; }
    setBusy(true);
    try {
      const id = deck === "new" ? (await createDeck({ name, area: src.area, subject: src.subject })).id : deck;
      await addCards(id, [{ front: front.trim(), back: back.trim(), area: src.area || "Geral", subject: src.subject || "Geral", tags: [], difficulty: null, image: image ? await resolveImage(image) : null, image_side: side }], "questao");
      toast.success("Flashcard criado");
      onClose();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-2 rounded border border-primary/50 p-3">
      <p className="text-sm font-medium">Novo flashcard desta questão</p>
      <textarea className={inp} rows={3} value={front} onChange={(e) => setFront(e.target.value)} placeholder="Frente" />
      <textarea className={inp} rows={3} value={back} onChange={(e) => setBack(e.target.value)} placeholder="Verso" />
      <CardImageField image={image} side={side} onChange={(i, sd) => { setImage(i); setSide(sd); }} />
      <select className={inp} value={deck} onChange={(e) => setDeck(e.target.value)}>
        {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        <option value="new">+ Novo baralho</option>
      </select>
      {deck === "new" && <input className={inp} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do baralho" />}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Salvando…" : "Salvar flashcard"}</button>
        <button className="chip" onClick={onClose}>Cancelar</button>
      </div>
    </div>
  );
}
