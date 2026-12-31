import { LoadingBlock } from "@/components/ui/skeleton";
import { useEffect, useMemo, useState } from "react";
import type { Question, Attempt } from "@/lib/store";
import { useSubjectFlashcards } from "@/lib/flashcards";
import { useSession } from "@/lib/store";
import { getThr, DEFAULT_THR } from "@/lib/painel-stats";
import { cn } from "@/lib/utils";

type Card = { front: string; back: string };

function answerText(q: Question) {
  const opts = Array.isArray(q.options) ? (q.options as { letter: string; text: string }[]) : [];
  const o = opts.find((x) => x.letter === q.answer);
  const a = q.answer === "C" && !o ? "Certo" : q.answer === "E" && !o ? "Errado" : q.answer ?? "";
  return [o ? `${o.letter}) ${o.text}` : a, q.explanation].filter(Boolean).join("\n\n");
}

export function PainelFlashcards({ questions, attempts, topicStats }: { questions: Question[]; attempts: Record<string, Attempt>; topicStats?: { subject: string; total: number; right: number }[] }) {
  const { session } = useSession();
  const [thr, setT] = useState(DEFAULT_THR);
  useEffect(() => setT(getThr()), []);
  const subjects = useMemo(() => {
    const m = new Map<string, { r: number; w: number; wrongQs: Question[] }>();
    for (const q of questions) {
      const a = attempts[q.id];
      if (!a || !q.subject) continue;
      const h = a.hist ?? [{ c: a.correct }];
      const s = m.get(q.subject) ?? { r: 0, w: 0, wrongQs: [] };
      for (const x of h) x.c ? s.r++ : s.w++;
      if (h.some((x) => !x.c)) s.wrongQs.push(q);
      m.set(q.subject, s);
    }
    if (topicStats) {
      const aggregate = new Map<string, { total: number; right: number }>();
      for (const t of topicStats) { const r = aggregate.get(t.subject) ?? { total: 0, right: 0 }; r.total += Number(t.total); r.right += Number(t.right); aggregate.set(t.subject, r); }
      for (const [subject, t] of aggregate) { const r = m.get(subject) ?? { r: 0, w: 0, wrongQs: [] }; r.r = t.right; r.w = t.total - t.right; m.set(subject, r); }
    }
    return [...m.entries()]
      .map(([name, s]) => ({ name, pct: Math.round((s.r / (s.r + s.w)) * 100), wrongQs: s.wrongQs }))
      .filter((s) => s.pct < thr.att)
      .sort((a, b) => a.pct - b.pct);
  }, [questions, attempts, thr, topicStats]);

  const [sel, setSel] = useState("");
  const cur = subjects.find((s) => s.name === sel) ?? subjects[0];
  const ownCards = useSubjectFlashcards(session?.user.id, cur?.name);
  const deck: Card[] = useMemo(() => {
    if (!cur) return [];
    const fromQ = cur.wrongQs.map((q) => ({ front: q.statement, back: answerText(q) }));
    const own = (ownCards.data ?? []).filter((c) => c.subject.toLowerCase() === cur.name.toLowerCase());
    return [...own, ...fromQ];
  }, [cur, ownCards.data]);
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState(false);
  useEffect(() => { setI(0); setFlip(false); }, [cur?.name, ownCards.data]);

  if (!subjects.length) return <p className="py-10 text-center text-muted-foreground">Nenhum assunto crítico ou em atenção. Continue respondendo questões!</p>;
  const c = deck[i];
  const go = (d: number) => { setFlip(false); setI((v) => (v + d + deck.length) % deck.length); };

  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">Assuntos abaixo de {thr.att}% de acerto. Cartões gerados das questões que você errou e dos seus flashcards do mesmo assunto.</p>
      <div className="flex flex-wrap gap-2">
        {subjects.map((s) => (
          <button key={s.name} className={cn("chip", cur?.name === s.name && "chip-active")} onClick={() => setSel(s.name)}>
            {s.name} · <span className={s.pct < thr.crit ? "text-primary-text" : ""}>{s.pct}%</span>
          </button>
        ))}
      </div>
      {ownCards.isLoading && <LoadingBlock kind="decks" label="Carregando flashcards do assunto…" />}
      {ownCards.isError && <button type="button" className="chip" onClick={() => void ownCards.refetch()}>
        Tentar carregar os flashcards do assunto novamente
      </button>}
      {c && (
        <>
          <button onClick={() => setFlip((f) => !f)} className="paper-card block min-h-56 w-full whitespace-pre-wrap p-6 text-left">
            <p className="mb-3 text-xs uppercase tracking-widest text-muted-foreground">{flip ? "Resposta" : "Pergunta"} · {i + 1}/{deck.length}</p>
            <p className={cn("text-base leading-relaxed", flip && "text-success")}>{flip ? c.back || "Sem gabarito." : c.front}</p>
            {!flip && <p className="mt-4 text-xs text-muted-foreground">Toque para ver a resposta</p>}
          </button>
          <div className="flex justify-between gap-2">
            <button className="chip" onClick={() => go(-1)}>← Anterior</button>
            <button className="chip" onClick={() => go(1)}>Próximo →</button>
          </div>
        </>
      )}
    </section>
  );
}
