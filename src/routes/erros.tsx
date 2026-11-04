import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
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
  const { questions, attempts, notes, setNote, tags, setTags, answer } = useStore();
  const { highlights, setHighlights } = useStore();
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
      {all.length === 0 ? (
        <p className="py-16 text-center font-display text-2xl text-muted-foreground">
          Nada para revisar. <Link to="/" className="text-primary underline">Resolver questões</Link>
        </p>
      ) : (
        <>
          <SubjectFilter subjects={subjects} value={subject} onChange={setSubject} />
          <div className="space-y-6">
            {list.map((q, i) => (
              <QuestionCard key={q.id} fresh q={q} index={i + 1} onAnswer={(l, ms, resp) => answer(q, l, ms, resp)} note={notes[q.id]} onNote={(t) => setNote(q.id, t)} tags={tags[q.id] ?? []} onTags={(t) => setTags(q.id, t)} highlights={highlights[q.id] ?? []} onHighlights={(h) => setHighlights(q.id, h)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
