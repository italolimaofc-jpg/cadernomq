import { StudyMaterialLinkFields } from "@/components/StudyMaterialLinkFields";
import { MATERIAL_LINK_REQUIRED, resolveMaterialLink, suggestMaterialLink, type MaterialLink } from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { useState } from "react";
import { toast } from "sonner";
import type { GeneratedCard } from "@/lib/flashcards.functions";
import type { CardDraft } from "@/lib/flashcard-json";
import type { Deck } from "@/lib/flashcards";
import { FlashcardEditor } from "./FlashcardEditor";

/** Preview of AI-generated cards: approve, edit or discard each one, then save to a deck. */
export function AiCardPreview({ cards, area, subject, decks, defaultDeckName, onSave, onDiscard }: {
  cards: GeneratedCard[];
  area: string;
  subject: string;
  decks: Deck[];
  defaultDeckName: string;
  onSave: (deckId: string | null, deckName: string, cards: CardDraft[], link: MaterialLink | null) => Promise<void>;
  onDiscard: () => void;
}) {
  const [items, setItems] = useState<GeneratedCard[]>(cards);
  const [editing, setEditing] = useState<number | null>(null);
  const [target, setTarget] = useState("novo");
  const [saving, setSaving] = useState(false);
  const catalog = useStudyMaterialCatalog();
  const [link, setLink] = useState(() => suggestMaterialLink([{ area, subject }]));
  const resolvedLink = resolveMaterialLink(link, catalog.facets, catalog.taxonomy);

  async function confirm() {
    if (!items.length || saving) return;
    if (target === "novo" && !resolvedLink) { toast.error(MATERIAL_LINK_REQUIRED); return; }
    setSaving(true);
    try {
      await onSave(
        target === "novo" ? null : target,
        defaultDeckName,
        items.map((c) => ({ front: c.front, back: c.back, area, subject, tags: c.tags, difficulty: c.difficulty })),
        target === "novo" ? resolvedLink : null,
      );
      toast.success(`${items.length} flashcards salvos`);
      onDiscard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="paper-card space-y-3 p-6">
      <p className="font-display text-2xl">{items.length} cartões gerados</p>
      <p className="text-sm text-muted-foreground">Revise, edite ou descarte cartões antes de salvar.</p>
      <ul className="max-h-96 space-y-2 overflow-auto text-sm">
        {items.map((c, i) => (
          <li key={i} className="rounded bg-muted p-3">
            {editing === i ? (
              <FlashcardEditor
                initial={{ front: c.front, back: c.back, area, subject, tags: c.tags, difficulty: c.difficulty }}
                onSave={(nc) => { setItems(items.map((x, j) => (j === i ? { ...x, front: nc.front, back: nc.back, tags: nc.tags, difficulty: nc.difficulty as GeneratedCard["difficulty"] } : x))); setEditing(null); }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <>
                <p className="font-medium">{c.front}</p>
                <p className="mt-1 text-muted-foreground">{c.back}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className="chip" onClick={() => setEditing(i)}>Editar</button>
                  <button type="button" className="chip" onClick={() => setItems(items.filter((_, j) => j !== i))}>Descartar</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      {items.length > 0 && (
        <>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Baralho de destino</span>
            <select className="tag-input w-full" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="novo">Criar novo: {defaultDeckName}</option>
              {decks.map((d) => <option key={d.id} value={d.id}>Adicionar a: {d.name}</option>)}
            </select>
          </label>
          {target === "novo" && <StudyMaterialLinkFields value={link} onChange={setLink} catalog={catalog} disabled={saving} />}
          <div className="flex gap-2">
            <button type="button" className="btn-primary" disabled={saving} onClick={confirm}>{saving ? "Salvando…" : "Salvar no baralho"}</button>
            <button type="button" className="chip" disabled={saving} onClick={onDiscard}>Descartar tudo</button>
          </div>
        </>
      )}
    </div>
  );
}
