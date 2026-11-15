import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useFlashcards, type Flashcard } from "@/lib/flashcards";
import { isDue, RATINGS, type Rating } from "@/lib/srs";
import { nativeFeedback } from "@/lib/native";

export const Route = createFileRoute("/flashcards/estudar/$deckId")({
  head: () => ({
    meta: [
      { title: "Estudar flashcards — Caderno de Questões" },
      { name: "description", content: "Sessão de revisão com repetição espaçada." },
      { property: "og:title", content: "Estudar flashcards — Caderno de Questões" },
      { property: "og:description", content: "Sessão de revisão com repetição espaçada." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Estudar,
});

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = a[i], other = a[j];
    if (current !== undefined && other !== undefined) [a[i], a[j]] = [other, current];
  }
  return a;
}

function Estudar() {
  const { deckId } = Route.useParams();
  const { ready, decks, cards, reviewCard } = useFlashcards();
  const reviewAll = deckId === "hoje";

  const base = useMemo(() => {
    const list = reviewAll ? cards.filter((c) => isDue(c.next_due ? Date.parse(c.next_due) : null)) : cards.filter((c) => c.deck_id === deckId);
    return list;
  }, [cards, deckId, reviewAll]);

  const [session, setSession] = useState<Flashcard[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [done, setDone] = useState(0);
  const [acertos, setAcertos] = useState(0);
  const [dificuldades, setDificuldades] = useState(0);

  const touch = useRef<number | null>(null);
  const [drag, setDrag] = useState(0);
  const deck = decks.find((d) => d.id === deckId);
  // Freeze the queue once cards load so DB updates don't reshuffle the session.
  if (session === null && ready && base.length) setSession(base);
  const queue = session ?? base;
  const card = queue[idx];

  if (!ready) return <p className="py-16 text-center text-muted-foreground">Carregando…</p>;
  if (!queue.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-muted-foreground">{reviewAll ? "Nenhum cartão para revisar hoje. 🎉" : "Este baralho não tem cartões."}</p>
        <Link to="/flashcards" className="mt-4 inline-block text-primary underline">Voltar aos flashcards</Link>
      </div>
    );
  }

  async function rate(r: Rating) {
    if (!card) return;
    try {
      await reviewCard(card, r);
      void nativeFeedback(r === "sei" ? "success" : r === "nao_sei" ? "error" : "warning");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao registrar");
    }
    if (r === "sei") setAcertos((n) => n + 1);
    if (r !== "sei") setDificuldades((n) => n + 1);
    setDone((n) => n + 1);
    setFlipped(false);
    // "Não sei" requeues the card at the end of the session.
    // "Não sei" re-adds the card once at the end; every rating advances.
    if (r === "nao_sei") {
      const rest = queue.slice(idx + 1);
      if (!rest.some((c) => c.id === card.id)) setSession([...queue, card]);
    }
    setIdx((i) => i + 1);
  }

  const finished = idx >= queue.length;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm"><Link to="/flashcards" className="text-muted-foreground hover:text-foreground">← Sair da revisão</Link></p>
          <h1 className="font-display text-3xl">{reviewAll ? "Revisão de hoje" : deck?.name ?? "Estudo"}</h1>
        </div>
        <div className="flex gap-2">
          <button type="button" className="chip" onClick={() => { setSession(shuffle(queue)); setIdx(0); setFlipped(false); }}>Embaralhar</button>
          <button type="button" className="chip" onClick={() => { setSession(base); setIdx(0); setFlipped(false); setDone(0); setAcertos(0); setDificuldades(0); }}>Reiniciar</button>
        </div>
      </div>

      <div>
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{Math.min(idx + 1, queue.length)} de {queue.length}</span>
          <span>{acertos} sei · {dificuldades} dificuldades</span>
        </div>
        <div className="progress-track mt-1"><div className="progress-fill" style={{ width: `${(done / queue.length) * 100}%` }} /></div>
      </div>

      {finished ? (
        <div className="paper-card space-y-3 p-8 text-center">
          <p className="font-display text-3xl">Sessão concluída!</p>
          <p className="text-sm text-muted-foreground">{acertos} dominados · {dificuldades} com dificuldade nesta sessão.</p>
          <div className="flex justify-center gap-2">
            <button type="button" className="chip" onClick={() => { setSession(base); setIdx(0); setFlipped(false); setDone(0); setAcertos(0); setDificuldades(0); }}>Estudar novamente</button>
            <Link to="/flashcards" className="btn-primary">Voltar</Link>
          </div>
        </div>
      ) : card && (
        <>
          <button
            type="button"
            onClick={() => setFlipped((v) => !v)}
            onTouchStart={(e) => { touch.current = e.touches[0]?.clientX ?? null; }}
            onTouchMove={(e) => { if (touch.current !== null && flipped) setDrag((e.touches[0]?.clientX ?? 0) - touch.current); }}
            onTouchEnd={() => { const d = drag; touch.current = null; setDrag(0); if (flipped && Math.abs(d) > 90) void rate(d > 0 ? "sei" : "nao_sei"); }}
            className={`fc-card paper-card block min-h-64 w-full p-8 text-center ${flipped ? "is-flipped" : ""}`}
            style={{ transform: drag ? `translateX(${drag}px) rotate(${drag / 20}deg)` : undefined, borderColor: drag > 40 ? "var(--success)" : drag < -40 ? "var(--primary)" : undefined }}
          >
            <p className="text-xs uppercase tracking-widest text-muted-foreground">{flipped ? "Verso · deslize → sei / ← não sei" : "Frente · toque para virar"}</p>
            <p className="mt-6 text-xl leading-relaxed">{flipped ? card.back : card.front}</p>
            {flipped && card.image && <img src={card.image} alt="" className="mx-auto mt-4 max-h-56 rounded" />}
            <p className="mt-6 text-xs text-muted-foreground">{card.area} · {card.subject}</p>
          </button>

          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="chip" disabled={idx === 0} onClick={() => { setIdx(idx - 1); setFlipped(false); }}>← Anterior</button>
            {!flipped && <button type="button" className="btn-primary" onClick={() => setFlipped(true)}>Revelar resposta</button>}
            <button type="button" className="chip" disabled={idx >= queue.length - 1} onClick={() => { setIdx(idx + 1); setFlipped(false); }}>Próximo →</button>
          </div>

          {flipped && (
            <div className="fc-rate grid grid-cols-3 gap-2">
              {RATINGS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={r.id === "sei" ? "btn-primary" : "chip"}
                  onClick={() => rate(r.id)}
                >
                  {r.label}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
