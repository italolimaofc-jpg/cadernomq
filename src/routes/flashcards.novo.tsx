import { LoadingBlock } from "@/components/ui/skeleton";
import { StudyMaterialLinkFields } from "@/components/StudyMaterialLinkFields";
import { resolveMaterialLink, UNLINKED_LABEL } from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useRef, useState } from "react";
import { toast } from "sonner";
import { useFlashcards } from "@/lib/flashcards";
import { FlashcardEditor } from "@/components/FlashcardEditor";
import type { CardDraft } from "@/lib/flashcard-json";

export const Route = createFileRoute("/flashcards/novo")({
  head: () => ({
    meta: [
      { title: "Criar flashcards — Caderno" },
      { name: "description", content: "Crie um baralho e cadastre cartões manualmente." },
      { property: "og:title", content: "Criar flashcards — Caderno" },
      { property: "og:description", content: "Crie um baralho e cadastre cartões manualmente." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { area?: string; subject?: string } => ({
    ...(typeof search["area"] === "string" ? { area: search["area"] } : {}),
    ...(typeof search["subject"] === "string" ? { subject: search["subject"] } : {}),
  }),
  component: NovoBaralho,
});

const ImageFlashcardPreview = lazy(() => import("@/components/ImageFlashcardPreview").then(module => ({ default: module.ImageFlashcardPreview })));

const BLANK: CardDraft = { front: "", back: "", area: "", subject: "", tags: [], difficulty: null };

function NovoBaralho() {
  const { createDeck, createImageDeck, addCards } = useFlashcards();
  const navigate = useNavigate();
  const defaults = Route.useSearch();
  const [imagePreview, setImagePreview] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [area, setArea] = useState(defaults.area === UNLINKED_LABEL ? "" : defaults.area ?? "");
  const [subject, setSubject] = useState(defaults.area === UNLINKED_LABEL ? "" : defaults.subject ?? "");
  const catalog = useStudyMaterialCatalog();
  const link = resolveMaterialLink({ area, subject }, catalog.facets, catalog.taxonomy);
  const [deckId, setDeckId] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState(0);
  const savingImage = useRef(false);

  async function saveImage(source: string, cards: CardDraft[]) {
    if (savingImage.current) return;
    if (!link) { toast.error("Escolha um vínculo ou confirme que deseja continuar sem vínculo."); return; }
    savingImage.current = true;
    setSaving(true);
    try {
      const id = await createImageDeck({ name, description, ...link }, source, cards);
      toast.success("Baralho salvo");
      await navigate({ to: "/flashcards/$deckId", params: { deckId: id } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar o baralho.");
    } finally {
      savingImage.current = false;
      setSaving(false);
    }
  }

  async function ensureDeck() {
    if (deckId) return deckId;
    if (!name.trim()) { toast.error("Dê um nome ao baralho."); return null; }
    if (!link) { toast.error("Escolha um vínculo ou confirme que deseja continuar sem vínculo."); return null; }
    const d = await createDeck({ name, description, ...link });
    setDeckId(d.id);
    return d.id;
  }

  async function saveCard(c: CardDraft, finish: boolean) {
    setSaving(true);
    try {
      const id = await ensureDeck();
      if (!id) return;
      await addCards(id, [c]);
      setCount((n) => n + 1);
      toast.success("Cartão salvo");
      if (finish) navigate({ to: "/flashcards/$deckId", params: { deckId: id } });
      else setKey((k) => k + 1); // reset editor for the next card in sequence
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="deck-creation mx-auto max-w-2xl space-y-6">
      <h1 className="study-title">Criar flashcards</h1>
      {!deckId && <button type="button" className="chip min-h-11" aria-expanded={imagePreview} disabled={saving}
        onClick={() => setImagePreview(value => !value)}>
        {imagePreview ? "Voltar ao flashcard de texto" : "Criar flashcard por imagem"}
      </button>}
      <div className="space-y-6">
        <div className="study-form space-y-4 border-t border-border pt-4">
          <h2 className="study-section-title">Baralho</h2>
          <label className="block">
            <span className="mb-1 block text-sm text-muted-foreground">Nome</span>
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Fisiologia Cardiovascular" disabled={!!deckId} />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-muted-foreground">Descrição (opcional)</span>
            <input className="field" value={description} onChange={(e) => setDescription(e.target.value)} disabled={!!deckId} />
          </label>
          <StudyMaterialLinkFields value={{ area, subject }} catalog={catalog} disabled={!!deckId || saving}
            onChange={value => { setArea(value.area); setSubject(value.subject); }} />
          {deckId && <p className="text-sm text-muted-foreground">Baralho criado — {count} cartão(ões) salvo(s). Continue adicionando ou conclua.</p>}
        </div>

        {imagePreview && <Suspense fallback={<LoadingBlock kind="image" label="Carregando…" />}>
          <ImageFlashcardPreview onSave={saveImage} saving={saving} />
        </Suspense>}
        <div hidden={imagePreview} className="study-form space-y-4 border-t border-border pt-4">
          <h2 className="study-section-title">Novo cartão</h2>
          <FlashcardEditor
            key={key}
            initial={{ ...BLANK, area, subject }}
            saving={saving}
            onSave={(c) => saveCard(c, false)}
          />
          {deckId && (
            <button type="button" className="chip" onClick={() => navigate({ to: "/flashcards/$deckId", params: { deckId } })}>Concluir e ver baralho</button>
          )}
        </div>
      </div>
    </div>
  );
}
