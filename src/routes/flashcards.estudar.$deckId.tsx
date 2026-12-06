import { isScheduledCardDue } from "@/lib/dashboard-today";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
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
  const overdueOnly = deckId === "vencidos";
  const reviewAll = deckId === "hoje" || overdueOnly;

  const base = useMemo(() => {
    if (overdueOnly) return cards.filter((card) => isScheduledCardDue(card.next_due));
    const list = reviewAll ? cards.filter((c) => isDue(c.next_due ? Date.parse(c.next_due) : null)) : cards.filter((c) => c.deck_id === deckId);
    return list;
  }, [cards, deckId, overdueOnly, reviewAll]);

  const [session, setSession] = useState<Flashcard[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [done, setDone] = useState(0);
  const [acertos, setAcertos] = useState(0);
  const [dificuldades, setDificuldades] = useState(0);

  const [instant, setInstant] = useState(false);
  const [pre, setPre] = useState<Rating | null>(null);
  const touch = useRef<number | null>(null);
  const keys = useRef<{ rate: (r: Rating) => void; go: (n: number) => void; idx: number; len: number; flipped: boolean; pre: Rating | null; finished: boolean; flip: () => void; setPre: (r: Rating | null) => void; setFlipped: (v: boolean) => void } | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const k = keys.current;
      const t = e.target as HTMLElement | null;
      if (!k || k.finished || e.ctrlKey || e.metaKey || e.altKey || t?.closest("input, textarea, select, [contenteditable='true']")) return;
      const map: Record<string, Rating> = { "1": "nao_sei", "2": "dificil", "3": "sei" };
      const r = map[e.key];
      if (r) {
        e.preventDefault();
        if (k.flipped) k.rate(r);
        else { k.setPre(r); k.setFlipped(true); }
      } else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (k.flipped && k.pre) k.rate(k.pre);
        else k.flip();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (k.idx < k.len) k.go(k.idx + 1);
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "p") {
        e.preventDefault();
        if (k.idx > 0) k.go(k.idx - 1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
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
        <p className="text-muted-foreground">{overdueOnly ? "Nenhum flashcard vencido." : reviewAll ? "Nenhum cartão para revisar hoje. 🎉" : "Este baralho não tem cartões."}</p>
        <Link to="/flashcards" className="mt-4 inline-block text-primary-text underline">
          Voltar aos flashcards
        </Link>
      </div>
    );
  }

  function go(next: number) {
    // Disable the flip transition while swapping cards so the next back face never shows.
    setInstant(true);
    setFlipped(false);
    setPre(null);
    setIdx(next);
    requestAnimationFrame(() => requestAnimationFrame(() => setInstant(false)));
  }

  function rate(r: Rating) {
    if (!card) return;
    void reviewCard(card, r);
    void nativeFeedback(r === "sei" ? "success" : r === "nao_sei" ? "error" : "warning");
    if (r === "sei") setAcertos((n) => n + 1);
    else setDificuldades((n) => n + 1);
    setDone((n) => n + 1);
    // "Não sei" re-adds the card once at the end; every rating advances.
    if (r === "nao_sei" && !queue.slice(idx + 1).some((c) => c.id === card.id)) setSession([...queue, card]);
    go(idx + 1);
  }

  const finished = idx >= queue.length;
  keys.current = { rate, go, idx, len: queue.length, flipped, pre, finished, flip: () => setFlipped((v) => !v), setPre, setFlipped };

  const img = card?.image;
  const imgSide = card?.image_side ?? "back";
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm"><Link to="/flashcards" className="text-muted-foreground hover:text-foreground">← Sair da revisão</Link></p>
          <h1 className="page-title">{overdueOnly ? "Flashcards vencidos" : reviewAll ? "Revisão de hoje" : (deck?.name ?? "Estudo")}</h1>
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
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="chip" onClick={() => { setSession(base); setIdx(0); setFlipped(false); setDone(0); setAcertos(0); setDificuldades(0); }}>Estudar novamente</button>
            <Link to="/flashcards" className="btn-primary">Voltar</Link>
          </div>
        </div>
      ) : card && (
        <>
          <div
            className="fc-scene"
            onTouchStart={(e) => { touch.current = e.touches[0]?.clientX ?? null; }}
            onTouchMove={(e) => { if (touch.current !== null && flipped) setDrag((e.touches[0]?.clientX ?? 0) - touch.current); }}
            onTouchEnd={() => { const d = drag; touch.current = null; setDrag(0); if (flipped && Math.abs(d) > 90) rate(d > 0 ? "sei" : "nao_sei"); }}
          >
            <div className={drag ? "" : "fc-drag"} style={{ transform: drag ? `translateX(${drag}px) rotate(${drag / 20}deg)` : undefined }}>
              <button
                type="button"
                aria-label={flipped ? "Mostrar frente" : "Virar cartão"}
                onClick={() => setFlipped((v) => !v)}
                className="fc-card3d"
                data-flipped={flipped}
                data-instant={instant}
              >
                <div className="fc-face" aria-hidden={flipped}>
                    <p className="text-xs font-semibold text-muted-foreground">
                      Frente · toque ou Espaço para virar
                    </p>
                    <p className="reading max-w-prose whitespace-pre-wrap">{card.front}</p>
                  {img && imgSide === "front" && <img src={img} alt="" className="max-h-56 rounded" />}
                  <p className="text-xs text-muted-foreground">{card.area} · {card.subject}</p>
                </div>
                <div className="fc-face fc-back" aria-hidden={!flipped} style={{ borderColor: drag > 40 ? "var(--success)" : drag < -40 ? "var(--primary)" : undefined }}>
                    <p className="text-xs font-semibold text-primary-text">
                      Verso · deslize → sei / ← não sei
                    </p>
                    <p className="reading max-w-prose whitespace-pre-wrap">{card.back}</p>
                  {img && imgSide === "back" && <img src={img} alt="" className="max-h-56 rounded" />}
                  <p className="text-xs text-muted-foreground">{card.area} · {card.subject}</p>
                </div>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="chip" disabled={idx === 0} onClick={() => go(idx - 1)}>← Anterior</button>
            {!flipped && <button type="button" className="btn-primary" onClick={() => setFlipped(true)}>Revelar resposta</button>}
            <button type="button" className="chip" onClick={() => go(idx + 1)}>Pular →</button>
          </div>

          {flipped && (
            <div className="fc-rate grid grid-cols-3 gap-2">
              {RATINGS.map((r, i) => (
                <button
                  key={r.id}
                  type="button"
                    className={`${r.id === "sei" ? "chip border-success bg-success-soft text-success" : r.id === "dificil" ? "chip border-warning bg-warning-soft text-warning" : "chip border-destructive bg-destructive-soft text-destructive"} ${pre === r.id ? "ring-3 ring-ring" : ""}`}
                  onClick={() => rate(r.id)}
                >
                  <span className="mr-1 hidden text-xs opacity-60 sm:inline">{i + 1}</span>{r.label}
                </button>
              ))}
            </div>
          )}
          <p className="hidden text-center text-xs text-muted-foreground sm:block">Atalhos: Espaço/Enter virar · 1 Não sei · 2 Dificuldade · 3 Sei · → pular · ← ou P voltar</p>
        </>
      )}
    </div>
  );
}
