import { StudyMaterialLinkFields } from "@/components/StudyMaterialLinkFields";
import { MATERIAL_LINK_REQUIRED, resolveMaterialLink, suggestMaterialLink } from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useFlashcards } from "@/lib/flashcards";
import { resolveImage } from "@/lib/images";
import { CardImageField } from "./CardImageField";

type Src = { area: string; subject: string; statement: string; options: { letter: string; text: string }[]; answer: string; explanation: string; images?: string[] };
const visualReference = /\[imagem\]|\b(?:figura|imagem|gr[aá]fico|foto|fotografia|ilustraç[aã]o|radiografia|traçado)\s+(?:a seguir|abaixo|acima|ao lado|apresentad[oa]|mostrad[oa])\b/i;

/** Builds a flashcard from question text locally (no AI cost) and saves it to a chosen deck. */
export function QuestionToCard({ src, onClose, sourceKind = "questao" }: { src: Src; onClose: () => void; sourceKind?: "questao" | "resumo" }) {
  const fromSummary = sourceKind === "resumo";
  const { decks, createDeck, addCards } = useFlashcards();
  const sourceImages = src.images?.filter(Boolean) ?? [];
  const dependsOnImage = sourceImages.length > 0 || [src.statement, ...src.options.map(o => o.text)].some(t => visualReference.test(t));
  const correct = src.options.find((o) => o.letter.toUpperCase() === src.answer.toUpperCase());
  const ans = correct ? `${correct.letter}) ${correct.text}` : src.answer ? `Resposta: ${src.answer}` : "";
  const [front, setFront] = useState(src.statement);
  const [back, setBack] = useState([ans, src.explanation].filter(Boolean).join("\n\n"));
  const [chosenDeck, setDeck] = useState<string | null>(null);
  const deck = chosenDeck ?? decks.find(d => d.area === src.area && d.subject === src.subject)?.id ?? decks[0]?.id ?? "new";
  const [name, setName] = useState(src.subject || src.area || (fromSummary ? "Resumos" : "Questões revisadas"));
  const catalog = useStudyMaterialCatalog();
  const [link, setLink] = useState(() => suggestMaterialLink([src]));
  const resolvedLink = resolveMaterialLink(link, catalog.facets, catalog.taxonomy);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [image, setImage] = useState<string | null>(sourceImages[0] ?? null);
  const [side, setSide] = useState<"front" | "back">("front");
  const [rewritten, setRewritten] = useState(false);
  const edited = front.trim() !== src.statement.trim();
  const canSaveImage = !dependsOnImage || !!image || (edited && rewritten);
  const inp = "min-h-10 w-full min-w-0 rounded border border-border bg-card px-2 py-1.5 text-sm";

  async function save(): Promise<void> {
    if (saving.current) return;
    if (!front.trim() || !back.trim()) { toast.error("Preencha frente e verso."); return; }
    if (!canSaveImage) { toast.error("Adicione uma imagem ou reescreva a frente para funcionar sem ela."); return; }
    if (deck === "new" && !name.trim()) { toast.error("Dê um nome ao novo baralho."); return; }
    if (deck === "new" && !resolvedLink) { toast.error(MATERIAL_LINK_REQUIRED); return; }
    saving.current = true;
    setBusy(true);
    try {
      const resolved = image ? await resolveImage(image) : null;
      let id = deck;
      if (id === "new") {
        id = (await createDeck({ name: name.trim(), ...resolvedLink })).id;
        setDeck(id); // Retry saving to this deck if persisting the card fails.
      }
      await addCards(id, [{ front: front.trim(), back: back.trim(), area: src.area || "Geral", subject: src.subject || "Geral", tags: [], difficulty: null, image: resolved, image_side: side }], fromSummary ? "manual" : "questao");
      toast.success("Flashcard criado");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o flashcard.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="min-w-0 space-y-3 rounded border border-primary/50 p-3">
      <div>
        <p className="text-sm font-medium">{fromSummary ? "Novo flashcard deste resumo" : "Novo flashcard desta questão"}</p>
        <p className="text-xs text-muted-foreground">{fromSummary
          ? "O trecho selecionado está no verso. Escreva uma pergunta curta na frente e ajuste a resposta se quiser."
          : "Em vez de copiar a questão inteira, escreva uma pergunta curta sobre o conceito que quer lembrar."}</p>
      </div>
      <label className="grid min-w-0 gap-1 text-sm">Frente
        <textarea className={inp} rows={3} value={front} autoFocus={fromSummary} disabled={busy} onChange={(e) => { setFront(e.target.value); setRewritten(false); }} />
      </label>
      <label className="grid min-w-0 gap-1 text-sm">Verso
        <textarea className={inp} rows={3} value={back} disabled={busy} onChange={(e) => setBack(e.target.value)} />
      </label>
      {sourceImages.length > 1 && <div className="flex flex-wrap gap-2" role="group" aria-label="Imagens da questão">
        {sourceImages.map((src, i) => (
          <button key={src + i} className="chip min-h-10" type="button" disabled={busy}
            aria-pressed={image === src} onClick={() => { setImage(src); setSide("front"); }}>
            Usar imagem {i + 1}
          </button>
        ))}
      </div>}
      <CardImageField image={image} side={side} onChange={(i, sd) => { if (!busy) { setImage(i); setSide(sd); setRewritten(false); } }} />
      {dependsOnImage && !image && (
        <div className="rounded-md bg-muted p-2 text-sm text-muted-foreground">
          <p>Adicione a figura ou reescreva a frente para que a pergunta faça sentido sem ela.</p>
          <label className="mt-1 flex min-h-10 cursor-pointer items-center gap-2">
            <input type="checkbox" checked={edited && rewritten} disabled={!edited || busy} onChange={e => setRewritten(e.target.checked)} />
            A pergunta faz sentido sem a imagem
          </label>
        </div>
      )}
      <label className="grid min-w-0 gap-1 text-sm">Baralho
        <select className={inp} value={deck} disabled={busy} onChange={(e) => setDeck(e.target.value)}>
          {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          <option value="new">+ Novo baralho</option>
        </select>
      </label>
      {deck === "new" && <label className="grid min-w-0 gap-1 text-sm">Nome do baralho
        <input className={inp} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
      </label>}
      {deck === "new" && <StudyMaterialLinkFields value={link} onChange={setLink} catalog={catalog} disabled={busy} />}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary min-h-10" disabled={busy || !canSaveImage} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar flashcard"}</button>
        <button type="button" className="chip min-h-10" disabled={busy} onClick={onClose}>Cancelar</button>
      </div>
    </div>
  );
}
