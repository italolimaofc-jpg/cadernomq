import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { SwipeList } from "@/components/SwipeList";
import { DEFAULT_CFG, getReviewCfg, inReview, setReviewCfg, waitMs, type ReviewCfg } from "@/lib/review";
import { useStore, type Question } from "@/lib/store";
import { usePublicBank } from "@/lib/public-bank";
import { PAGE_SIZE } from "@/lib/public-query";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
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

  const [bank, setBank] = useState<"privado" | "publico">("privado");
  const { notes, setNote, tags, setTags, highlights, setHighlights } = priv;
  const [page, setPage] = useState(0);
  const [cfg, setCfg] = useState<ReviewCfg>(DEFAULT_CFG);
  const [subject, setSubject] = useState('Todos');
  const pub = usePublicBank({ page, status: 'review', goal: cfg.goal, area: subject === 'Todos' ? [] : [subject] }, bank === 'publico');
  const questions: Question[] = bank === "privado" ? priv.questions : pub.questions;
  const attempts = bank === "privado" ? priv.attempts : pub.attempts;
  const answer = (q: Question, l: string, ms = 0, resp?: string) => (bank === "privado" ? priv.answer(q, l, ms, resp) : void pub.answer(q as never, l, resp, ms).catch(e => toast.error(e.message)));
  useEffect(() => setCfg(getReviewCfg()), []);
  const upd = (c: ReviewCfg) => { setCfg(c); setReviewCfg(c); setPage(0); };
  const wrong = useMemo(() => questions.filter((q) => inReview(attempts[q.id], cfg.goal)), [questions, attempts, cfg.goal]);
  // Keep the snapshot so a question answered correctly here stays visible until leaving.
  const [ids] = useState<Set<string>>(() => new Set());
  wrong.forEach((q) => ids.add(q.id));
  const all = questions.filter((q) => ids.has(q.id));
  const subjects = bank === "publico" ? pub.meta.filter(m => m.kind === "area").map(m => m.value).sort() : [...new Set(all.map((q) => q.area))].sort();
  const list = bank === 'publico' ? pub.questions : subject === "Todos" ? all : all.filter((q) => q.area === subject);
  const total = bank === 'publico' ? pub.total : wrong.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  useEffect(() => { if (bank === 'publico' && pub.ready && !pub.isFetching && page >= pages) setPage(pages - 1); }, [bank, pub.ready, pub.isFetching, page, pages]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Revisão de erros</h1>
        <p className="mt-2 text-muted-foreground">
          {total} {total === 1 ? "questão errada" : "questões erradas"}. Ela sai da lista após {cfg.goal} {cfg.goal === 1 ? "acerto" : "acertos"}{cfg.gapH ? `, com ${cfg.gapH}h entre eles` : ""}.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">Acertos para sair
          <select className="rounded border border-border bg-card px-2 py-1" value={cfg.goal} onChange={(e) => upd({ ...cfg, goal: +e.target.value })}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}x</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">Intervalo mínimo
          <select className="rounded border border-border bg-card px-2 py-1" value={cfg.gapH} onChange={(e) => upd({ ...cfg, gapH: +e.target.value })}>
            {[0, 4, 12, 24, 48, 72].map((n) => <option key={n} value={n}>{n ? `${n} horas` : "Sem intervalo"}</option>)}
          </select>
        </label>
      </div>
      <div className="flex gap-2">
        {(["privado", "publico"] as const).map((b) => <button key={b} className={cn("chip", bank === b && "chip-active")} onClick={() => { setBank(b); ids.clear(); setSubject("Todos"); setPage(0); }}>{b === "privado" ? "Meu Banco" : "Banco Público"}</button>)}
      </div>
      {pub.error && bank === 'publico' && <div role="alert">{pub.error.message}<Button variant="outline" onClick={() => void pub.retry()}>Tentar novamente</Button></div>}
      {bank === 'publico' && !pub.ready ? <p>Carregando…</p> : list.length === 0 ? (
        <p className="status-panel">
          Nada para revisar.{" "}
          <Link to="/" className="text-primary-text underline">
            Resolver questões
          </Link>
        </p>
      ) : (
        <>
          <SubjectFilter subjects={subjects} value={subject} onChange={v => { setSubject(v); setPage(0); }} />
          {bank === 'publico' && pages > 1 && <div className="flex items-center justify-center gap-3"><Button variant="outline" disabled={page === 0 || pub.isFetching} onClick={() => setPage(p => p - 1)}>Anterior</Button><span>{page + 1} / {pages}</span><Button variant="outline" disabled={page + 1 >= pages || pub.isFetching} onClick={() => setPage(p => p + 1)}>Próxima</Button></div>}
          <SwipeList
            className="mx-auto max-w-3xl space-y-6"
            resetKey={`${bank}-${page}-${subject}`}
            {...(bank === "publico"
              ? {
                  page,
                  totalPages: pages,
                  grandTotal: total,
                  offset: page * PAGE_SIZE,
                  onNextPage: () => setPage((p) => Math.min(p + 1, pages - 1)),
                  onPrevPage: () => setPage((p) => Math.max(0, p - 1)),
                }
              : {})}
          >
            {list.map((q, i) => {
              const a = attempts[q.id]; const w = waitMs(a, cfg.gapH); const s = a?.streak ?? 0;
              return <div key={bank + q.id} className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Acertos: {Math.min(s, cfg.goal)}/{cfg.goal} · {s >= cfg.goal ? "Concluída!" : w ? `Aguardando intervalo (${Math.ceil(w / 3_600_000)}h restantes para contar)` : "Pronta para revisar"}
              </p>
              <QuestionCard key={bank + q.id} fresh q={q} index={(bank === "publico" ? page * PAGE_SIZE : 0) + i + 1} onAnswer={(l, ms, resp) => answer(q, l, ms, resp)} {...(bank === "privado" ? { note: notes[q.id], onNote: (t: string) => setNote(q.id, t), tags: tags[q.id] ?? [], onTags: (t: string[]) => setTags(q.id, t), highlights: highlights[q.id] ?? [], onHighlights: (h: string[]) => setHighlights(q.id, h) } : {})} />
              </div>;
            })}
          </SwipeList>
        </>
      )}
    </div>
  );
}
