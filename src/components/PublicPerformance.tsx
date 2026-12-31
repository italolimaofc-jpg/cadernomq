import { LoadingBlock } from "@/components/ui/skeleton";
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { usePublicBank, usePublicStats } from '@/lib/public-bank';
import { Button } from '@/components/ui/button';
import { PainelFlashcards } from './PainelFlashcards';

export function PublicPerformance() {
  const stats = usePublicStats();
  const [by, setBy] = useState<'area' | 'assunto'>('area');
  const [tab, setTab] = useState<'stats' | 'cards'>('stats');
  const [subject, setSubject] = useState('');
  const [page, setPage] = useState(0);
  const errors = usePublicBank({ page, status: 'Erradas', subject: subject ? [subject] : [] }, tab === 'cards');
  const d = stats.data;
  if (stats.error && !d) return <div role="alert">{stats.error.message}<Button variant="outline" onClick={() => void stats.refetch()}>Tentar novamente</Button></div>;
  if (!d) return <LoadingBlock kind="performance" label="Carregando desempenho…" />;
  const rows = by === 'area' ? d.areas : d.topics.map(t => ({ ...t, name: `${t.subject} · ${t.area}` }));
  const metaTotals = (name: string) => errors.meta.filter(m => by === 'area' ? m.kind === 'area' && m.value === name : m.kind === 'subject' && `${m.value} · ${m.parent}` === name).reduce((n, m) => n + Number(m.n), 0);
  return <section className="space-y-6">
    <div className="flex gap-2"><Button variant={tab === 'stats' ? 'secondary' : 'outline'} onClick={() => setTab('stats')}>Estatísticas</Button><Button variant={tab === 'cards' ? 'secondary' : 'outline'} onClick={() => setTab('cards')}>Flashcards</Button></div>
    <p className="text-sm text-muted-foreground">{Number(d.total).toLocaleString('pt-BR')} questões · {d.done} respondidas</p>
      <div className="paper-card grid grid-cols-3 divide-x divide-border">
        {[
          ["Acertos", d.right],
          ["Erros", d.done - d.right],
          ["Aproveitamento", `${d.done ? Math.round((d.right / d.done) * 100) : 0}%`],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 p-3 sm:p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="font-display text-xl tabular-nums sm:text-2xl">{value}</p>
          </div>
        ))}
      </div>
    {tab === 'cards' ? <>
      <select aria-label="Assunto dos flashcards" className="tag-input max-w-full" value={subject} onChange={e => { setSubject(e.target.value); setPage(0); }}><option value="">Todos os assuntos</option>{[...new Set(d.topics.filter(t => t.wrong > 0).map(t => t.subject))].sort().map(s => <option key={s}>{s}</option>)}</select>
      {errors.error ? <p role="alert">{errors.error.message}</p> : !errors.ready ? <LoadingBlock kind="decks" label="Carregando…" /> : <PainelFlashcards questions={errors.questions} attempts={errors.attempts} topicStats={d.topics} />}
      {errors.total > 25 && <div className="flex items-center justify-center gap-3"><Button variant="outline" disabled={page === 0 || errors.isFetching} onClick={() => setPage(p => p - 1)}>Anterior</Button><span>{page + 1} / {Math.ceil(errors.total / 25)}</span><Button variant="outline" disabled={(page + 1) * 25 >= errors.total || errors.isFetching} onClick={() => setPage(p => p + 1)}>Próxima</Button></div>}
    </> : <>
      <h2 className="font-display text-2xl">Evolução diária</h2>
      {d.days.length > 0 && <div className="h-56 w-full min-w-0"><ResponsiveContainer width="100%" height="100%"><BarChart data={d.days.slice(-30)}><XAxis dataKey="date" tickFormatter={v => String(v).slice(5)} stroke="var(--muted-foreground)" /><YAxis stroke="var(--muted-foreground)" allowDecimals={false} /><Tooltip contentStyle={{ background: 'var(--card)', borderColor: 'var(--border)', color: 'var(--foreground)' }} /><Bar dataKey="total" name="Respondidas" fill="var(--muted-foreground)" /><Bar dataKey="right" name="Acertos" fill="var(--success)" /></BarChart></ResponsiveContainer></div>}
      <h2 className="font-display text-2xl">Detalhado</h2>
      <div className="flex gap-2"><Button variant={by === 'area' ? 'secondary' : 'outline'} onClick={() => setBy('area')}>Por área</Button><Button variant={by === 'assunto' ? 'secondary' : 'outline'} onClick={() => setBy('assunto')}>Por assunto</Button></div>
          {!rows.length ? (
            <p className="text-muted-foreground">
              Responda algumas questões para ver seu desempenho.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {[...rows]
                .sort((a, b) => b.total - a.total)
                .map((r) => (
                  <div
                    key={r.name}
                    className="flex flex-wrap items-center justify-between gap-3 py-4"
                  >
                    <span className="font-medium">{r.name}</span>
                    <span className="text-sm text-muted-foreground">
                      <span className="text-success">{r.right} ✓</span> ·{" "}
                      <span className="text-destructive">{r.wrong} ✗</span> · {r.total}/
                      {metaTotals(r.name)} respondidas · {Math.round((r.right / r.total) * 100)}%
                      {r.ms > 0 ? ` · ${Math.round(r.ms / r.total / 1000)}s/questão` : ""}
                    </span>
                  </div>
                ))}
            </div>
          )}
          <Link
            to="/banco-publico"
            search={{ status: "Erradas" }}
            className="text-primary-text underline"
          >
            Resolver questões erradas
          </Link>
    </>}
  </section>;
}
