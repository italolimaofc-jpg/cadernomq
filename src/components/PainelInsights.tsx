import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Area, AreaChart, Bar, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import type { Question, Attempt } from "@/lib/store";
import { items, summary, timeline, diagnose, fmtPace, TARGET_MS, type Win, type Diag } from "@/lib/painel-stats";
import { fmtTime } from "@/routes/painel";
import { cn } from "@/lib/utils";

const tip = { contentStyle: { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8 } };
const WINS: [Win, string][] = [[7, "7 dias"], [30, "30 dias"], [90, "3 meses"], [0, "Tudo"]];

export function PainelInsights({ questions, attempts }: { questions: Question[]; attempts: Record<string, Attempt> }) {
  const [win, setWin] = useState<Win>(30);
  const [subj, setSubj] = useState("");
  const [weekly, setWeekly] = useState(false);
  const all = useMemo(() => items(questions, attempts, win), [questions, attempts, win]);
  const s = useMemo(() => summary(all), [all]);
  const subjects = useMemo(() => [...new Set(all.map((i) => i.q.subject).filter(Boolean))].sort(), [all]);
  const tl = useMemo(() => timeline(subj ? all.filter((i) => i.q.subject === subj) : all, weekly), [all, subj, weekly]);
  const d = useMemo(() => diagnose(all), [all]);
  const pace = !s.avg ? "" : s.avg < TARGET_MS * 0.6 ? "Rápido" : s.avg <= TARGET_MS ? "No ritmo" : "Lento";

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {WINS.map(([w, l]) => <button key={w} className={cn("chip", win === w && "chip-active")} onClick={() => setWin(w)}>{l}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          ["Tempo de estudo", fmtTime(s.ms)],
          ["Ritmo médio", fmtPace(s.avg), pace && `${pace} · meta 2min30s`],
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
            <select className="chip bg-transparent" value={subj} onChange={(e) => setSubj(e.target.value)}>
              <option value="">Todos os assuntos</option>
              {subjects.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <button className={cn("chip", !weekly && "chip-active")} onClick={() => setWeekly(false)}>Dia</button>
            <button className={cn("chip", weekly && "chip-active")} onClick={() => setWeekly(true)}>Semana</button>
          </div>
        </div>
        {tl.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Sem respostas neste período.</p> : (
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={tl}><XAxis dataKey="data" stroke="var(--muted-foreground)" /><YAxis domain={[0, 100]} unit="%" stroke="var(--muted-foreground)" /><Tooltip {...tip} /><Area type="monotone" dataKey="precisão" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.2} /></AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {tl.length > 0 && (
        <div className="paper-card space-y-3 p-4">
          <h2 className="font-display text-2xl">Volume e tempo de estudo</h2>
          <ResponsiveContainer width="100%" height={220}>
            <ComposedChart data={tl}><XAxis dataKey="data" stroke="var(--muted-foreground)" /><YAxis yAxisId="l" allowDecimals={false} stroke="var(--muted-foreground)" /><YAxis yAxisId="r" orientation="right" unit="m" stroke="var(--muted-foreground)" /><Tooltip {...tip} /><Legend /><Bar yAxisId="l" dataKey="questões" fill="var(--muted-foreground)" /><Line yAxisId="r" type="monotone" dataKey="minutos" stroke="var(--primary)" /></ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="space-y-3">
        <h2 className="font-display text-2xl">Pontos a melhorar</h2>
        {all.length < 3 ? <p className="text-sm text-muted-foreground">Responda mais questões para gerar o diagnóstico (mínimo 3 por assunto).</p> : (
          <div className="grid gap-4 md:grid-cols-2">
            <DiagCard title="Assuntos críticos" hint="Menos de 50% de acerto" rows={d.critical} tone="text-primary" fmt={(r) => `${r.pct}%`} action />
            <DiagCard title="Em atenção" hint="Entre 50% e 70%" rows={d.attention} tone="text-primary" fmt={(r) => `${r.pct}%`} action />
            <DiagCard title="Queda recente" hint="Caiu 15+ pontos nos últimos 15 dias" rows={d.falling} tone="text-primary" fmt={(r) => `${r.old}% → ${r.recent}%`} action />
            <DiagCard title="Gargalos de tempo" hint="Acerta, mas demora 50% acima da sua média" rows={d.slow} tone="text-foreground" fmt={(r) => fmtPace(r.avg)} />
            <DiagCard title="Pontos fortes" hint="85% ou mais de acerto" rows={d.strong} tone="text-success" fmt={(r) => `${r.pct}%`} />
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
            <li key={r.name} className="flex justify-between gap-2"><span className="truncate">{r.name} <span className="text-muted-foreground">({r.total})</span></span><span className={tone}>{fmt(r)}</span></li>
          ))}
        </ul>
      )}
      {action && rows.length > 0 && <Link to="/erros" className="mt-3 inline-block text-xs text-primary underline">Revisar erros →</Link>}
    </div>
  );
}
