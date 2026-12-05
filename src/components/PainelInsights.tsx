import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Area, AreaChart, Bar, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import type { Question, Attempt } from "@/lib/store";
import { items, summary, timeline, diagnose, fmtPace, fmtTime, getThr, setThr, DEFAULT_THR, type Thr, type Win, type Diag } from "@/lib/painel-stats";
import { cn } from "@/lib/utils";

const tip = { contentStyle: { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--card-foreground)" }, labelStyle: { color: "var(--muted-foreground)" }, itemStyle: { color: "var(--card-foreground)" }, cursor: { fill: "var(--muted)", fillOpacity: 0.4 } };
const WINS: [Win, string][] = [[7, "7 dias"], [30, "30 dias"], [90, "3 meses"], [0, "Tudo"]];

export function PainelInsights({ questions, attempts }: { questions: Question[]; attempts: Record<string, Attempt> }) {
  const [win, setWin] = useState<Win>(30);
  const [subj, setSubj] = useState("");
  const [weekly, setWeekly] = useState(false);
  const all = useMemo(() => items(questions, attempts, win), [questions, attempts, win]);
  const s = useMemo(() => summary(all), [all]);
  const subjects = useMemo(() => [...new Set(all.map((i) => i.q.subject).filter(Boolean))].sort(), [all]);
  const tl = useMemo(() => timeline(subj ? all.filter((i) => i.q.subject === subj) : all, weekly), [all, subj, weekly]);
  const [thr, setT] = useState<Thr>(DEFAULT_THR);
  const [cfgOpen, setCfgOpen] = useState(false);
  useEffect(() => setT(getThr()), []);
  const upd = (k: keyof Thr, v: number) => { const n = { ...thr, [k]: v }; setT(n); setThr(n); };
  const TARGET_MS = thr.pace * 1000;
  const d = useMemo(() => diagnose(all, thr), [all, thr]);
  const pace = !s.avg ? "" : s.avg < TARGET_MS * 0.6 ? "Rápido" : s.avg <= TARGET_MS ? "No ritmo" : "Lento";

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {WINS.map(([w, l]) => <button key={w} className={cn("chip", win === w && "chip-active")} onClick={() => setWin(w)}>{l}</button>)}
        <button className={cn("chip", cfgOpen && "chip-active")} onClick={() => setCfgOpen((o) => !o)}>⚙ Limiares</button>
      </div>
      {cfgOpen && (
        <div className="paper-card grid grid-cols-2 gap-3 p-4 md:grid-cols-4">
          {([["pace", "Ritmo ideal (segundos/questão)"], ["crit", "Crítico abaixo de (%)"], ["att", "Em atenção abaixo de (%)"], ["strong", "Forte a partir de (%)"]] as [keyof Thr, string][]).map(([k, l]) => (
            <label key={k} className="flex flex-col gap-1 text-xs text-muted-foreground">{l}
              <input type="number" min={1} className="rounded border border-border bg-card px-2 py-1.5 text-sm text-foreground" value={thr[k]} onChange={(e) => upd(k, Math.max(1, Number(e.target.value) || 1))} />
            </label>
          ))}
          <button className="chip col-span-2 md:col-span-4 justify-self-start" onClick={() => { setT(DEFAULT_THR); setThr(DEFAULT_THR); }}>Restaurar padrão</button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          ["Tempo de estudo", fmtTime(s.ms)],
          ["Ritmo médio", fmtPace(s.avg), pace && `${pace} · meta ${fmtPace(TARGET_MS)}`],
          ["Dias ativos", String(s.days)],
          ["Precisão no período", `${s.pct}%`, `${s.total} questões`],
        ].map(([l, v, sub]) => (
          <div key={l} className="paper-card p-4">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">{l}</p>
            <p className="mt-1 font-display text-3xl">{v}</p>
            {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
          </div>
        ))}
      </div>

      <div className="paper-card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl">Evolução da precisão</h2>
          <div className="flex flex-wrap gap-2">
            <select className="chip bg-card text-foreground [color-scheme:dark]" value={subj} onChange={(e) => setSubj(e.target.value)}>
              <option value="">Todos os assuntos</option>
              {subjects.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <button className={cn("chip", !weekly && "chip-active")} onClick={() => setWeekly(false)}>Dia</button>
            <button className={cn("chip", weekly && "chip-active")} onClick={() => setWeekly(true)}>Semana</button>
          </div>
        </div>
        {tl.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Sem respostas neste período.</p> : (
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={tl}>
              <XAxis dataKey="data" stroke="var(--muted-foreground)" />
              <YAxis domain={[0, 100]} unit="%" stroke="var(--muted-foreground)" />
              <Tooltip {...tip} />
              <Area
                type="monotone"
                dataKey="precisão"
                stroke="var(--primary-text)"
                fill="var(--coral)"
                fillOpacity={0.2}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {tl.length > 0 && (
        <div className="paper-card space-y-3 p-4">
          <h2 className="font-display text-2xl">Volume e tempo de estudo</h2>
          <ResponsiveContainer width="100%" height={220}>
            <ComposedChart data={tl}>
              <XAxis dataKey="data" stroke="var(--muted-foreground)" />
              <YAxis yAxisId="l" allowDecimals={false} stroke="var(--muted-foreground)" />
              <YAxis yAxisId="r" orientation="right" unit="m" stroke="var(--muted-foreground)" />
              <Tooltip {...tip} />
              <Legend />
              <Bar yAxisId="l" dataKey="questões" fill="var(--info-text)" />
              <Line yAxisId="r" type="monotone" dataKey="minutos" stroke="var(--primary-text)" />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="space-y-3">
        <h2 className="font-display text-2xl">Pontos a melhorar</h2>
        {all.length < 3 ? <p className="text-sm text-muted-foreground">Responda mais questões para gerar o diagnóstico (mínimo 3 por assunto).</p> : (
          <div className="grid gap-4 md:grid-cols-2">
            <DiagCard
              title="Assuntos críticos"
              hint={`Menos de ${thr.crit}% de acerto`}
              rows={d.critical}
              tone="text-destructive"
              fmt={(r) => `${r.pct}%`}
              action
            />
            <DiagCard
              title="Em atenção"
              hint={`Entre ${thr.crit}% e ${thr.att}%`}
              rows={d.attention}
              tone="text-warning"
              fmt={(r) => `${r.pct}%`}
              action
            />
            <DiagCard
              title="Queda recente"
              hint="Caiu 15+ pontos nos últimos 15 dias"
              rows={d.falling}
              tone="text-destructive"
              fmt={(r) => `${r.old}% → ${r.recent}%`}
              action
            />
            <DiagCard title="Gargalos de tempo" hint="Acerta, mas demora 50% acima da sua média" rows={d.slow} tone="text-foreground" fmt={(r) => fmtPace(r.avg)} />
            <DiagCard title="Pontos fortes" hint={`${thr.strong}% ou mais de acerto`} rows={d.strong} tone="text-success" fmt={(r) => `${r.pct}%`} />
          </div>
        )}
      </div>
    </section>
  );
}

function DiagCard({ title, hint, rows, tone, fmt, action }: { title: string; hint: string; rows: Diag[]; tone: string; fmt: (r: Diag) => string; action?: boolean }) {
  return (
    <div className="paper-card p-4">
      <p className="font-medium">{title}</p>
      <p className="mb-2 text-xs text-muted-foreground">{hint}</p>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum assunto aqui.</p> : (
        <ul className="space-y-1 text-sm">
          {rows.slice(0, 5).map((r) => (
            <li key={r.name} className="flex justify-between gap-2">
              <span className="truncate">
                {r.name} <span className="text-muted-foreground">({r.total})</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className={tone}>{fmt(r)}</span>
                {action && (
                  <Link
                    to="/banco-publico"
                    search={{ assunto: r.name, status: "Erradas" }}
                    className="text-xs text-primary-text underline"
                  >
                    Revisar →
                  </Link>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
