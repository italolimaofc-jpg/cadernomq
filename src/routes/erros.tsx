import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useStore, type Question } from "@/lib/store";
import { usePublicBank } from "@/lib/public-bank";
import { cn } from "@/lib/utils";
import { QuestionCard, SubjectFilter } from "@/components/QuestionCard";

export const Route = createFileRoute("/erros")({
  head: () => ({
    meta: [
      { title: "Revisão de erros — Caderno de Questões" },
      { name: "description", content: "Refaça somente as questões que você errou, filtrando por assunto." },
      { property: "og:title", content: "Revisão de erros — Caderno de Questões" },
      { property: "og:description", content: "Refaça as questões que você errou." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Erros,
});

function Erros() {
  const priv = useStore();
  const pub = usePublicBank();
  const [bank, setBank] = useState<"privado" | "publico">("privado");
  const { notes, setNote, tags, setTags, highlights, setHighlights } = priv;
  const questions: Question[] = bank === "privado" ? priv.questions : pub.questions;
  const attempts = bank === "privado" ? priv.attempts : pub.attempts;
  const answer = (q: Question, l: string, ms: number, resp?: string) => (bank === "privado" ? priv.answer(q, l, ms, resp) : void pub.answer(q as never, l, resp));
  const [subject, setSubject] = useState("Todos");
  const wrong = useMemo(() => questions.filter((q) => attempts[q.id] && !attempts[q.id]!.correct), [questions, attempts]);
  // Keep the snapshot so a question answered correctly here stays visible until leaving.
  const [ids] = useState<Set<string>>(() => new Set());
  wrong.forEach((q) => ids.add(q.id));
  const all = questions.filter((q) => ids.has(q.id));
  const subjects = [...new Set(all.map((q) => q.area))].sort();
  const list = subject === "Todos" ? all : all.filter((q) => q.area === subject);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-5xl">Revisão de erros</h1>
        <p className="mt-2 text-muted-foreground">
          {wrong.length} {wrong.length === 1 ? "questão errada" : "questões erradas"}. Acertou? Ela sai da lista.
        </p>
      </div>
      <div className="flex gap-2">
        {(["privado", "publico"] as const).map((b) => <button key={b} className={cn("chip", bank === b && "chip-active")} onClick={() => { setBank(b); ids.clear(); setSubject("Todos"); }}>{b === "privado" ? "Meu Banco" : "Banco Público"}</button>)}
      </div>
      {all.length === 0 ? (
        <p className="py-16 text-center font-display text-2xl text-muted-foreground">
          Nada para revisar. <Link to="/" className="text-primary underline">Resolver questões</Link>
        </p>
      ) : (
        <>
          <SubjectFilter subjects={subjects} value={subject} onChange={setSubject} />
          <div className="space-y-6">
            {list.map((q, i) => (
              <QuestionCard key={bank + q.id} fresh q={q} index={i + 1} onAnswer={(l, ms, resp) => answer(q, l, ms, resp)} {...(bank === "privado" ? { note: notes[q.id], onNote: (t: string) => setNote(q.id, t), tags: tags[q.id] ?? [], onTags: (t: string[]) => setTags(q.id, t), highlights: highlights[q.id] ?? [], onHighlights: (h: string[]) => setHighlights(q.id, h) } : {})} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
