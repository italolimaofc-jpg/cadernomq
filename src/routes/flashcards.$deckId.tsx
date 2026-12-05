import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useFlashcards, type Flashcard } from "@/lib/flashcards";
import { MASTERY_LABEL, isDue } from "@/lib/srs";
import { FlashcardEditor } from "@/components/FlashcardEditor";
import { DeckImporter } from "@/components/DeckImporter";
import { downloadDeckJson } from "@/lib/flashcard-json";

export const Route = createFileRoute("/flashcards/$deckId")({
  head: () => ({
    meta: [
      { title: "Baralho — Caderno de Questões" },
      { name: "description", content: "Gerencie e estude os cartões do baralho." },
      { property: "og:title", content: "Baralho — Caderno de Questões" },
      { property: "og:description", content: "Gerencie e estude os cartões do baralho." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DeckPage,
});

function DeckPage() {
  const { deckId } = Route.useParams();
  const navigate = useNavigate();
  const { ready, decks, cards, updateDeck, deleteDeck, duplicateDeck, addCards, updateCard, deleteCard, duplicateCard } = useFlashcards();
  const [editingDeck, setEditingDeck] = useState(false);
  const [editingCard, setEditingCard] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [search, setSearch] = useState("");

  const deck = decks.find((d) => d.id === deckId);
  const deckCards = useMemo(() => cards.filter((c) => c.deck_id === deckId), [cards, deckId]);
  const filtered = deckCards.filter((c) => !search || `${c.front} ${c.back} ${c.tags.join(" ")}`.toLowerCase().includes(search.toLowerCase()));
  const dominados = deckCards.filter((c) => c.mastery === "dominado").length;
  const dueN = deckCards.filter((c) => isDue(c.next_due ? Date.parse(c.next_due) : null)).length;

  if (!ready) return <p className="py-16 text-center text-muted-foreground">Carregando…</p>;
  if (!deck)
    return (
      <p className="py-16 text-center text-muted-foreground">
        Baralho não encontrado.{" "}
        <Link to="/flashcards" className="text-primary-text underline">
          Voltar
        </Link>
      </p>
    );

  async function removeDeck() {
    if (!confirm(`Excluir o baralho "${deck!.name}" e seus ${deckCards.length} cartões?`)) return;
    try {
      await deleteDeck(deck!.id);
      toast.success("Baralho excluído");
      navigate({ to: "/flashcards" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm"><Link to="/flashcards" className="text-muted-foreground hover:text-foreground">← Flashcards</Link></p>
          <h1 className="page-title">{deck.name}</h1>
          {deck.description && <p className="mt-1 text-sm text-muted-foreground">{deck.description}</p>}
          <p className="mt-1 text-xs text-muted-foreground">{deck.area} · {deck.subject} · criado em {new Date(deck.created_at).toLocaleDateString("pt-BR")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/flashcards/estudar/$deckId" params={{ deckId }} className="btn-primary">Estudar{dueN ? ` (${dueN})` : ""}</Link>
          <button type="button" className="chip" onClick={() => setEditingDeck((v) => !v)}>Editar</button>
          <button type="button" className="chip" onClick={() => duplicateDeck(deck.id).then(() => toast.success("Baralho duplicado"), (e) => toast.error(e.message))}>Duplicar</button>
          <button type="button" className="chip" onClick={() => updateDeck(deck.id, { is_public: !deck.is_public }).then(() => toast.success(deck.is_public ? "Baralho agora é privado" : "Baralho publicado na Comunidade"), (e) => toast.error(e.message))}>{deck.is_public ? "Tornar privado" : "Publicar na Comunidade"}</button>
          <button type="button" className="chip" onClick={() => downloadDeckJson(deck.name, deckCards)}>Exportar JSON</button>
          <button type="button" className="chip" onClick={removeDeck}>Excluir</button>
        </div>
      </div>

      <div className="paper-card p-4">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Progresso de aprendizagem</span>
          <span>{dominados}/{deckCards.length} dominados</span>
        </div>
        <div className="progress-track mt-2"><div className="progress-fill" style={{ width: deckCards.length ? `${(dominados / deckCards.length) * 100}%` : 0 }} /></div>
      </div>

      {editingDeck && (
        <div className="paper-card space-y-3 p-6">
          <p className="font-display text-2xl">Editar baralho</p>
          {(["name", "description", "area", "subject"] as const).map((f) => (
            <label key={f} className="block">
              <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">{{ name: "Nome", description: "Descrição", area: "Disciplina", subject: "Assunto" }[f]}</span>
              <input className="tag-input w-full" defaultValue={deck[f] ?? ""} onChange={(e) => updateDeck(deck.id, { [f]: e.target.value })} />
            </label>
          ))}
          <button type="button" className="chip" onClick={() => setEditingDeck(false)}>Concluir</button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary" onClick={() => setAdding((v) => !v)}>Adicionar cartão</button>
        <button type="button" className="chip" onClick={() => setShowImport((v) => !v)}>Importar JSON</button>
        <input className="tag-input ml-auto" placeholder="Pesquisar cartões…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {showImport && <DeckImporter decks={decks.filter((d) => d.id !== deckId)} onImport={async (id, name, drafts) => { await addCards(id ?? deckId, drafts, "json"); }} />}
      {adding && (
        <div className="paper-card p-6">
          <FlashcardEditor
            initial={{ front: "", back: "", area: deck.area, subject: deck.subject, tags: [], difficulty: null }}
            onSave={async (c) => { await addCards(deckId, [c]); toast.success("Cartão adicionado"); setAdding(false); }}
            onCancel={() => setAdding(false)}
          />
        </div>
      )}

      <ul className="space-y-2">
        {filtered.map((c) => (
          <li key={c.id} className="paper-card p-4">
            {editingCard === c.id ? (
              <FlashcardEditor
                initial={{ front: c.front, back: c.back, area: c.area, subject: c.subject, tags: c.tags, difficulty: c.difficulty, image: c.image, image_side: c.image_side }}
                onSave={async (nc) => { await updateCard(c.id, nc); toast.success("Cartão salvo"); setEditingCard(null); }}
                onCancel={() => setEditingCard(null)}
              />
            ) : (
              <CardRow card={c} onEdit={() => setEditingCard(c.id)} onDuplicate={() => duplicateCard(c.id).then(() => toast.success("Cartão duplicado"))} onDelete={() => { if (confirm("Excluir este cartão?")) deleteCard(c.id).then(() => toast.success("Cartão excluído")); }} />
            )}
          </li>
        ))}
        {filtered.length === 0 && <p className="text-sm text-muted-foreground">Nenhum cartão {search ? "encontrado" : "neste baralho ainda"}.</p>}
      </ul>
    </div>
  );
}

function CardRow({ card, onEdit, onDuplicate, onDelete }: { card: Flashcard; onEdit: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" className="block w-full text-left" onClick={() => setOpen((v) => !v)}>
        <p className="font-medium">{card.front}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {card.area} · {card.subject}
          {card.difficulty ? ` · ${card.difficulty}` : ""} · {MASTERY_LABEL[card.mastery]}
          {card.next_due && card.mastery !== "novo" ? ` · próxima revisão ${new Date(card.next_due).toLocaleDateString("pt-BR")}` : ""}
        </p>
        {card.tags.length > 0 && <p className="mt-1 flex flex-wrap gap-1">{card.tags.map((t) => <span key={t} className="user-tag">{t}</span>)}</p>}
      </button>
      {open && (
        <div className="mt-3 border-t border-border pt-3">
          <p className="text-sm text-muted-foreground">{card.back}</p>
          {card.image && <img src={card.image} alt="" className="mt-2 max-h-48 rounded" />}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="chip" onClick={onEdit}>Editar</button>
            <button type="button" className="chip" onClick={onDuplicate}>Duplicar</button>
            <button type="button" className="chip" onClick={onDelete}>Excluir</button>
          </div>
        </div>
      )}
    </div>
  );
}
