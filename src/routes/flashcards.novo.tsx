import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { useFlashcards } from "@/lib/flashcards";
import { FlashcardEditor } from "@/components/FlashcardEditor";
import type { CardDraft } from "@/lib/flashcard-json";

export const Route = createFileRoute("/flashcards/novo")({
  head: () => ({
    meta: [
      { title: "Criar flashcards — Caderno de Questões" },
      { name: "description", content: "Crie um baralho e cadastre cartões manualmente." },
      { property: "og:title", content: "Criar flashcards — Caderno de Questões" },
      { property: "og:description", content: "Crie um baralho e cadastre cartões manualmente." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NovoBaralho,
});

const BLANK: CardDraft = { front: "", back: "", area: "", subject: "", tags: [], difficulty: null };

function NovoBaralho() {
  const { createDeck, addCards } = useFlashcards();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [area, setArea] = useState("");
  const [subject, setSubject] = useState("");
  const [deckId, setDeckId] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState(0);

  async function ensureDeck() {
    if (deckId) return deckId;
    if (!name.trim()) { toast.error("Dê um nome ao baralho."); return null; }
    const d = await createDeck({ name, description, area, subject });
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
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="font-display text-5xl">Criar flashcards</h1>
      <div className="paper-card space-y-4 p-6">
        <p className="font-display text-2xl">Baralho</p>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Nome</span>
          <input className="tag-input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Fisiologia Cardiovascular" disabled={!!deckId} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Descrição (opcional)</span>
          <input className="tag-input w-full" value={description} onChange={(e) => setDescription(e.target.value)} disabled={!!deckId} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Disciplina</span>
            <input className="tag-input w-full" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Ex.: Fisiologia" disabled={!!deckId} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Assunto</span>
            <input className="tag-input w-full" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ex.: Sistema cardiovascular" disabled={!!deckId} />
          </label>
        </div>
        {deckId && <p className="text-sm text-muted-foreground">Baralho criado — {count} cartão(ões) salvo(s). Continue adicionando ou conclua.</p>}
      </div>

      <div className="paper-card space-y-4 p-6">
        <p className="font-display text-2xl">Novo cartão</p>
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
  );
}
