import { useServerFn } from "@tanstack/react-start";
import { useAiSettings } from "@/lib/use-ai-settings";
import { AiSettings } from "@/components/ByokDialog";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useFlashcards, type Flashcard } from "@/lib/flashcards";
import { useStore } from "@/lib/store";
import { usePublicStats, fetchPublicPage } from "@/lib/public-bank";
import { parsePublicSearch } from "@/lib/public-query";
import { isDue } from "@/lib/srs";
import { DeckImporter } from "@/components/DeckImporter";
import { AiCardPreview } from "@/components/AiCardPreview";
import { FlashcardStats } from "@/components/FlashcardStats";
import { generateFlashcardsFromErrors, type GeneratedCard } from "@/lib/flashcards.functions";

export const Route = createFileRoute("/flashcards/")({
  head: () => ({
    meta: [
      { title: "Flashcards — Caderno de Questões" },
      { name: "description", content: "Aprenda, revise e domine os conteúdos com flashcards e repetição espaçada." },
      { property: "og:title", content: "Flashcards — Caderno de Questões" },
      { property: "og:description", content: "Aprenda, revise e domine os conteúdos." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FlashcardsHome,
});

function FlashcardsHome() {
  const ai = useAiSettings();
  const generateErrors = useServerFn(generateFlashcardsFromErrors);
  const { ready, decks, cards, createDeck, addCards } = useFlashcards();
  const store = useStore();
  const pub = usePublicStats();
  const [showImport, setShowImport] = useState(false);
  const [aiSubject, setAiSubject] = useState<string | null>(null);
  const [aiCards, setAiCards] = useState<GeneratedCard[] | null>(null);
  const [generating, setGenerating] = useState(false);

  const now = Date.now();
  const due = cards.filter((c) => isDue(c.next_due ? Date.parse(c.next_due) : null, now));
  const dominados = cards.filter((c) => c.mastery === "dominado");
  const novos = cards.filter((c) => c.mastery === "novo");
  const [q, setQ] = useState("");
  const [diff, setDiff] = useState("Todas");
  const [sort, setSort] = useState("recentes");
  const shown = useMemo(() => {
    const score: Record<string, number> = { "Fácil": 1, "Média": 2, "Difícil": 3 };
    const info = new Map(decks.map((d) => {
      const dc = cards.filter((c) => c.deck_id === d.id && c.difficulty);
      const avg = dc.length ? dc.reduce((s, c) => s + (score[c.difficulty!] ?? 2), 0) / dc.length : 0;
      const label = !avg ? "" : avg < 1.67 ? "Fácil" : avg < 2.34 ? "Média" : "Difícil";
      return [d.id, { avg, label }] as const;
    }));
    const t = q.trim().toLowerCase();
    return decks
      .filter((d) => !t || `${d.name} ${d.area} ${d.subject}`.toLowerCase().includes(t))
      .filter((d) => diff === "Todas" || info.get(d.id)?.label === diff)
      .sort((a, b) => sort === "az" ? a.name.localeCompare(b.name) : sort === "za" ? b.name.localeCompare(a.name)
        : sort === "antigos" ? a.created_at.localeCompare(b.created_at) : sort === "dificil" ? info.get(b.id)!.avg - info.get(a.id)!.avg
        : b.created_at.localeCompare(a.created_at));
  }, [decks, cards, q, diff, sort]);

  /** Wrong-answer ranking across private + public banks (min. 3 answered per subject). */
  const ranking = useMemo(() => {
    type Agg = { area: string; subject: string; total: number; correct: number; wrong: { statement: string; explanation: string | null }[] };
    const bySubject = new Map<string, Agg>();
    const feed = (qs: { id: string; area: string; subject: string; statement: string; explanation: string | null }[], attempts: Record<string, { correct: boolean }>) => {
      for (const q of qs) {
        const a = attempts[q.id];
        if (!a) continue;
        const key = `${q.area}::${q.subject}`;
        const agg = bySubject.get(key) ?? { area: q.area, subject: q.subject, total: 0, correct: 0, wrong: [] };
        agg.total++;
        if (a.correct) agg.correct++;
        else if (agg.wrong.length < 40) agg.wrong.push({ statement: q.statement, explanation: q.explanation });
        bySubject.set(key, agg);
      }
    };
    feed(store.questions, store.attempts);
    for (const t of pub.data?.topics ?? []) {
      const key = `${t.area}::${t.subject}`;
      const agg = bySubject.get(key) ?? { area: t.area, subject: t.subject, total: 0, correct: 0, wrong: [] };
      agg.total += Number(t.total); agg.correct += Number(t.right); bySubject.set(key, agg);
    }
    return [...bySubject.values()]
      .filter((a) => a.total >= 3 && a.correct < a.total)
      .map((a) => ({ ...a, pct: Math.round((a.correct / a.total) * 100) }))
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 6);
  }, [store.questions, store.attempts, pub.data]);

  async function saveToDeck(deckId: string | null, deckName: string, drafts: Parameters<typeof addCards>[1], origin = "ia") {
    const id = deckId ?? (await createDeck({ name: deckName })).id;
    await addCards(id, drafts, origin);
  }

  async function genFromErrors(key: string) {
    const agg = ranking.find((r) => `${r.area}::${r.subject}` === key);
    if (!agg) return;
    setGenerating(true);
    setAiSubject(key);
    setAiCards(null);
    try {
      const publicErrors = await fetchPublicPage(parsePublicSearch({ area: [agg.area], subject: [agg.subject], status: 'Erradas' }));
      const questions = [...agg.wrong, ...publicErrors.questions.map(q => ({ statement: q.statement, explanation: q.explanation }))].slice(0, 40);
      const cards = await generateErrors({ data: { area: agg.area, subject: agg.subject, count: Math.min(10, Math.max(3, questions.length)), questions, byok: ai.byok } });
      if (!cards.length) throw new Error("A IA não retornou cartões.");
      setAiCards(cards);
    } catch (err) {
      ai.reportError(err);
      setAiSubject(null);
    } finally {
      setGenerating(false);
    }
  }

  if (!ready) return <p className="py-16 text-center text-muted-foreground">Carregando…</p>;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="page-title">Flashcards</h1>
        <p className="mt-1 text-muted-foreground">Aprenda, revise e domine os conteúdos.</p>
      </header>

      <div className="flex flex-wrap gap-2">
        <Link to="/flashcards/novo" className="btn-primary">Criar flashcards</Link>
        <Link to="/flashcards/ia" className="chip">Gerar com IA</Link>
        <button type="button" className="chip" onClick={() => setShowImport((v) => !v)}>Importar JSON</button>
      </div>

      {showImport && <DeckImporter decks={decks} onImport={(id, name, drafts) => saveToDeck(id, name, drafts, "json")} />}

      <section className="paper-card grid grid-cols-2 gap-px bg-border sm:grid-cols-5">
        {[
          { n: cards.length, l: "Flashcards" },
          { n: decks.length, l: "Baralhos" },
          { n: due.length, l: "Para revisar hoje" },
          { n: dominados.length, l: "Dominados" },
          { n: novos.length, l: "Não estudados" },
        ].map((s) => (
          <div key={s.l} className="min-w-0 bg-card p-3">
            <p className="font-display text-3xl">{s.n}</p>
            <p className="text-xs text-muted-foreground">{s.l}</p>
          </div>
        ))}
      </section>

      {due.length > 0 && (
        <section className="paper-card flex flex-wrap items-center justify-between gap-3 p-6">
          <div>
            <p className="font-display text-2xl">Revisar hoje</p>
            <p className="text-sm text-muted-foreground">{due.length} cartão(ões) vencidos ou novos esperando por você.</p>
          </div>
          <Link to="/flashcards/estudar/$deckId" params={{ deckId: "hoje" }} className="btn-primary">Começar revisão</Link>
        </section>
      )}

      <section className="space-y-3">
        <p className="font-display text-2xl">Baralhos</p>
        {decks.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <input
              className="field flex-1 basis-52 text-sm"
              aria-label="Buscar baralho"
              placeholder="Buscar baralho…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              aria-label="Dificuldade"
              className="field w-auto text-sm"
              value={diff}
              onChange={(e) => setDiff(e.target.value)}
            >
              {["Todas", "Fácil", "Média", "Difícil"].map((o) => <option key={o}>{o}</option>)}
            </select>
            <select
              aria-label="Ordenar baralhos"
              className="field w-auto text-sm"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="recentes">Mais recentes</option><option value="antigos">Mais antigos</option>
              <option value="az">Nome A–Z</option><option value="za">Nome Z–A</option>
              <option value="dificil">Mais difíceis</option>
            </select>
          </div>
        )}
        {decks.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum baralho ainda. Crie o primeiro, gere com IA ou importe um JSON.</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum baralho encontrado.</p>
        ) : (
          <ul className="space-y-2">
            {shown.map((d) => {
              const dc = cards.filter((c) => c.deck_id === d.id);
              const done = dc.filter((c) => c.mastery === "dominado").length;
              const dueN = dc.filter((c) => isDue(c.next_due ? Date.parse(c.next_due) : null, now)).length;
              return (
                <li key={d.id}>
                  <Link
                    to="/flashcards/$deckId"
                    params={{ deckId: d.id }}
                    className="paper-card flex flex-wrap items-center justify-between gap-2 p-4 transition-colors hover:border-input"
                  >
                    <div>
                      <p className="font-medium">{d.name}</p>
                      <p className="text-xs text-muted-foreground">{d.area} · {d.subject} · {dc.length} cartões{dueN ? ` · ${dueN} para revisar` : ""}</p>
                    </div>
                    <div className="w-28">
                      <div className="progress-track"><div className="progress-fill" style={{ width: dc.length ? `${(done / dc.length) * 100}%` : 0 }} /></div>
                      <p className="mt-1 text-right text-xs text-success">
                        {done}/{dc.length} dominados
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <p className="font-display text-2xl">Estatísticas</p>
        <FlashcardStats cards={cards} />
      </section>

      <section className="space-y-3">
        <p className="font-display text-2xl">Aprenda com seus erros</p>
        <AiSettings settings={ai} />
        {ranking.length === 0 ? (
          <p className="text-sm text-muted-foreground">Responda questões nos bancos para que eu identifique seus pontos de dificuldade (mínimo de 3 questões por assunto).</p>
        ) : (
          <div className="paper-card overflow-x-auto p-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-widest text-muted-foreground">
                  <th className="pb-2 pr-4">Assunto</th>
                  <th className="pb-2 pr-4">Questões</th>
                  <th className="pb-2 pr-4">Aproveitamento</th>
                  <th className="pb-2" />
                </tr>
              </thead>
              <tbody>
                {ranking.map((r) => {
                  const key = `${r.area}::${r.subject}`;
                  return (
                    <tr key={key} className="border-t border-border">
                      <td className="py-2 pr-4"><span className="font-medium">{r.subject}</span> <span className="text-xs text-muted-foreground">({r.area})</span></td>
                      <td className="py-2 pr-4">{r.total}</td>
                      <td className="py-2 pr-4">
                        <span
                          className={r.pct < 60 ? "text-primary-text" : "text-muted-foreground"}
                        >
                          {r.pct}%
                        </span>
                      </td>
                      <td className="py-2 text-right">
                        <button type="button" className="chip" disabled={generating || !ai.canUse} onClick={() => genFromErrors(key)}>
                          {generating && aiSubject === key ? "Gerando…" : "Gerar flashcards sobre minhas dificuldades"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {aiSubject && aiCards && (
          <AiCardPreview
            cards={aiCards}
            area={ranking.find((r) => `${r.area}::${r.subject}` === aiSubject)?.area ?? "Geral"}
            subject={ranking.find((r) => `${r.area}::${r.subject}` === aiSubject)?.subject ?? "Geral"}
            decks={decks}
            defaultDeckName={`Revisão: ${ranking.find((r) => `${r.area}::${r.subject}` === aiSubject)?.subject ?? "dificuldades"}`}
            onSave={(id, name, drafts) => saveToDeck(id, name, drafts, "erros")}
            onDiscard={() => { setAiSubject(null); setAiCards(null); }}
          />
        )}
      </section>
    </div>
  );
}
