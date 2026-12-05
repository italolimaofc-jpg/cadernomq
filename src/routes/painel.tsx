import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useStore, type Question, type Attempt } from "@/lib/store";
import { PublicPerformance } from "@/components/PublicPerformance";
import { cn } from "@/lib/utils";
import { PainelInsights } from "@/components/PainelInsights";
import { PainelHome } from "@/components/PainelHome";
import { PainelFlashcards } from "@/components/PainelFlashcards";

export const Route = createFileRoute("/painel")({
  head: () => ({
    meta: [
      { title: "Painel de desempenho — Caderno de Questões" },
      { name: "description", content: "Veja seus acertos e erros por assunto, área ou etiqueta." },
      { property: "og:title", content: "Painel de desempenho — Caderno de Questões" },
      { property: "og:description", content: "Acertos e erros por assunto e etiqueta." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Painel,
});

type Row = { name: string; total: number; right: number; wrong: number; ms: number };

export function buildStats(
  questions: Question[],
  attempts: Record<string, Attempt>,
  keyOf: (q: Question) => string[],
): Row[] {
  const m = new Map<string, Row>();
  for (const q of questions) {
    for (const k of keyOf(q)) {
      const r = m.get(k) ?? { name: k, total: 0, right: 0, wrong: 0, ms: 0 };
      r.total++;
      const a = attempts[q.id];
      if (a) {
        a.correct ? r.right++ : r.wrong++;
        r.ms += a.ms ?? 0;
      }
      m.set(k, r);
    }
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

export function fmtTime(ms: number) {
  const min = Math.round(ms / 60_000);
  if (ms > 0 && min === 0) return "<1 min";
  return min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}min` : `${min} min`;
}

function Painel() {
  const priv = useStore();
  const [bank, setBank] = useState<"privado" | "publico">("privado");
  const questions: Question[] = priv.questions;
  const attempts = priv.attempts;
  const tags = bank === "privado" ? priv.tags : {};
  const [tab, setTab] = useState<"stats" | "cards">("stats");
  const [by, setBy] = useState<"area" | "assunto" | "etiqueta">("area");
  const rows = buildStats(questions, attempts, (q) =>
    by === "area" ? [q.area] : by === "assunto" ? [q.subject] : tags[q.id]?.length ? tags[q.id]! : ["Sem etiqueta"],
  );
  const right = questions.filter((q) => attempts[q.id]?.correct).length;
  const wrong = questions.filter((q) => attempts[q.id] && !attempts[q.id]!.correct).length;
  const pct = right + wrong ? Math.round((right / (right + wrong)) * 100) : 0;

  return (
    <div className="space-y-8">
      <h1 className="page-title">Painel</h1>
      <PainelHome questions={priv.questions} attempts={priv.attempts} />
      <div className="flex gap-2">
        <button className={cn("chip", bank === "privado" && "chip-active")} onClick={() => setBank("privado")}>Meu Banco</button>
        <button className={cn("chip", bank === "publico" && "chip-active")} onClick={() => setBank("publico")}>Banco Público</button>
      </div>
      {bank === "publico" ? <PublicPerformance /> : <>
      <div className="flex gap-2">
        <button className={cn("chip", tab === "stats" && "chip-active")} onClick={() => setTab("stats")}>Estatísticas</button>
        <button className={cn("chip", tab === "cards" && "chip-active")} onClick={() => setTab("cards")}>Flashcards</button>
      </div>
      {tab === "cards" ? <PainelFlashcards questions={questions} attempts={attempts} /> : <>
      <p className="text-sm text-muted-foreground">{right + wrong} respondidas</p>
              <div className="paper-card grid grid-cols-3 divide-x divide-border">
        {[
          ["Acertos", right, "text-success"],
                  ["Erros", wrong, "text-destructive"],
          ["Aproveitamento", `${pct}%`, "text-foreground"],
        ].map(([l, v, c]) => (
                  <div key={l as string} className="min-w-0 p-3 sm:p-4">
                    <p className="text-xs text-muted-foreground">{l}</p>
                    <p
                      className={cn(
                        "mt-1 font-display text-xl tabular-nums sm:text-2xl",
                        c as string,
                      )}
                    >
                      {v}
                    </p>
          </div>
        ))}
      </div>
      <PainelInsights questions={questions} attempts={attempts} />
      <h2 className="font-display text-2xl">Detalhado</h2>
      <div className="flex gap-2">
        {(["area", "assunto", "etiqueta"] as const).map((b) => (
          <button key={b} onClick={() => setBy(b)} className={cn("chip", by === b && "chip-active")}>
            {b === "area" ? "Por área" : b === "assunto" ? "Por assunto" : "Por etiqueta"}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="py-10 text-center text-muted-foreground">Responda algumas questões para ver seu desempenho.</p>
      ) : (
        <div className="paper-card divide-y divide-border">
          {rows.map((r) => {
            const done = r.right + r.wrong;
            return (
              <div key={r.name} className="p-5">
                        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-3">
                  <span className="font-medium">{by === "etiqueta" && r.name !== "Sem etiqueta" ? `#${r.name}` : r.name}</span>
                  <span className="text-sm text-muted-foreground">
                            <span className="text-success">{r.right} ✓</span> ·{" "}
                            <span className="text-destructive">{r.wrong} ✗</span> · {done}/{r.total}{" "}
                            respondidas
                    {done > 0 && ` · ${Math.round((r.right / done) * 100)}%`}
                    {r.ms > 0 && done > 0 && ` · ${Math.round(r.ms / done / 1000)}s/questão`}
                  </span>
                </div>
                <div className="stat-bar">
                  <div className="stat-right" style={{ width: `${(r.right / r.total) * 100}%` }} />
                  <div className="stat-wrong" style={{ width: `${(r.wrong / r.total) * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
      </>}
      </>}
    </div>
  );
}
