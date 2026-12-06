import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Target } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  type DashboardArea, type DashboardDay, type DashboardPerformance, type DashboardTopic,
} from "@/lib/dashboard-performance";
import { rankReview, type ReviewTopic } from "@/lib/review-ranking";
import { cn } from "@/lib/utils";

export type DashboardBank = "privado" | "publico";
const format = new Intl.NumberFormat("pt-BR");
const count = (n: number) => format.format(n);
const pct = (right: number, total: number) => total > 0 ? Math.round(right * 100 / total) : null;
const areaName = (area: string) => area || "Sem área";
const topicName = (subject: string) => subject || "Sem assunto";
const MIN_SAMPLE = 5;

type RankMode = "area" | "subject";
type RankRow = DashboardArea | DashboardTopic;
const hasSubject = (r: RankRow): r is DashboardTopic => "subject" in r;
const rowKey = (r: RankRow) => JSON.stringify([r.area, hasSubject(r) ? r.subject : null]);

function GroupOptions({ value, onChange, label }: {
  value: RankMode;
  onChange: (value: RankMode) => void;
  label: string;
}) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-2">
    {(["area", "subject"] as const).map((mode) =>
      <button key={mode} type="button" className={cn("chip min-h-10", mode === value && "chip-active")}
        aria-pressed={mode === value} onClick={() => onChange(mode)}>
        {mode === "area" ? "Por área" : "Por assunto"}
      </button>,
    )}
  </div>;
}

export function DashboardPriorities({ bank, pending, pendingState, stats, statsState }: {
  bank: DashboardBank;
  pending: readonly ReviewTopic[];
  pendingState: "loading" | "error" | "ready";
  stats: DashboardPerformance;
  statsState: "loading" | "error" | "ready";
}) {
  const [mode, setMode] = useState<RankMode>("subject");
  const counts = useMemo(() => rankReview(pending), [pending]);
  const queue = mode === "area" ? counts.areas : counts.subjects;
  const rows: RankRow[] = mode === "area" ? stats.areas : stats.topics;
  const weak = [...rows].filter(r => r.total >= MIN_SAMPLE).sort((a, b) =>
    a.right / a.total - b.right / b.total || b.total - a.total,
  );
  const small = rows.filter(r => r.total < MIN_SAMPLE).length;

  return (
    <section aria-labelledby="dashboard-priority" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-primary-text"><Target className="size-4" aria-hidden="true" /> Foco</p>
          <h2 id="dashboard-priority" className="font-display text-2xl">Prioridades de estudo</h2>
        </div>
        <GroupOptions label="Agrupar prioridades" value={mode} onChange={setMode} />
      </div>
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <article className="paper-card min-w-0 space-y-3 p-4 sm:p-5">
          <div>
            <h3 className="font-semibold">Mais pendências</h3>
            <p className="text-sm text-muted-foreground">Fila atual de revisão, independentemente do período.</p>
          </div>
          {pendingState === "loading" ? <p role="status" className="text-sm text-muted-foreground">Carregando fila…</p>
            : pendingState === "error" ? <p className="text-sm text-muted-foreground">Não foi possível consultar a fila.</p>
              : queue.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma questão pendente neste banco.</p>
                : <ol className="divide-y divide-border">
                  {queue.slice(0, 3).map(({ area, subject, count: total }) => (
                    <li key={JSON.stringify([area, subject])}>
                      <Link to="/erros" search={{ bank, area, subject }} className="flex min-h-11 items-center gap-2 rounded-sm py-2 text-sm hover:text-primary-text">
                        <span className="min-w-0 flex-1 break-words">
                          <span className="font-medium">{subject === undefined ? areaName(area ?? "") : topicName(subject)}</span>
                          {subject !== undefined && <span className="block text-xs text-muted-foreground">{areaName(area ?? "")}</span>}
                        </span>
                        <span className="shrink-0 tabular-nums">{count(total)} {total === 1 ? "questão" : "questões"}</span>
                        <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ol>}
        </article>
        <article className="paper-card min-w-0 space-y-3 p-4 sm:p-5">
          <div>
            <h3 className="font-semibold">Menor aproveitamento</h3>
            <p className="text-sm text-muted-foreground">No período selecionado, com pelo menos {MIN_SAMPLE} respostas.</p>
          </div>
          {statsState === "loading" ? <p role="status" className="text-sm text-muted-foreground">Carregando desempenho…</p>
            : statsState === "error" ? <p className="text-sm text-muted-foreground">Desempenho indisponível.</p>
              : weak.length === 0 ? <p className="text-sm text-muted-foreground">Ainda não há amostra suficiente para comparar.</p>
                : <ol className="divide-y divide-border">
                  {weak.slice(0, 3).map((r) => (
                    <li key={rowKey(r)}>
                      <Link to="/area-estudo" search={{ area: r.area || undefined, subject: hasSubject(r) ? r.subject || undefined : undefined, tab: "resumo" }}
                        className="flex min-h-11 items-center gap-2 rounded-sm py-2 text-sm hover:text-primary-text">
                        <span className="min-w-0 flex-1 break-words">
                          <span className="font-medium">{hasSubject(r) ? topicName(r.subject) : areaName(r.area)}</span>
                          {hasSubject(r) && <span className="block text-xs text-muted-foreground">{areaName(r.area)}</span>}
                        </span>
                        <span className="shrink-0 tabular-nums">{count(r.right)}/{count(r.total)} · {pct(r.right, r.total)}%</span>
                        <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ol>}
          {statsState === "ready" && small > 0 && (
            <p className="text-xs text-muted-foreground">Amostra pequena: {small} {small === 1 ? "grupo com menos de 5 respostas" : "grupos com menos de 5 respostas"}.</p>
          )}
        </article>
      </div>
    </section>
  );
}

function dayChart(days: readonly DashboardDay[]) {
  const grouped = new Map<string, { date: string; total: number; right: number }>();
  const monthly = days.length > 95;
  for (const d of days) {
    const date = monthly ? d.date.slice(0, 7) : d.date;
    const row = grouped.get(date) ?? { date, total: 0, right: 0 };
    row.total += d.total;
    row.right += d.right;
    grouped.set(date, row);
  }
  return [...grouped.values()].map(r => ({ ...r, accuracy: pct(r.right, r.total) }));
}

function shortDate(date: string) {
  const [y, m, d] = date.split("-");
  return d ? `${d}/${m}` : `${m}/${y}`;
}

export function DashboardPerformanceView({ stats, tagRows }: { stats: DashboardPerformance; tagRows?: DashboardArea[] | undefined }) {
  const [group, setGroup] = useState<RankMode | "tags">("area");
  const [expanded, setExpanded] = useState(false);
  const rows: RankRow[] = group === "area" ? stats.areas : group === "subject" ? stats.topics : tagRows ?? stats.areas;
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  const chart = useMemo(() => dayChart(stats.days), [stats.days]);
  const accuracy = pct(stats.right, stats.total);

  if (!stats.total) return <div className="paper-card p-5 text-sm text-muted-foreground">Nenhuma resposta registrada neste período e banco.</div>;

  return <div className="space-y-3">
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {([
        ["Respostas", count(stats.total), ""],
        ["Acertos", count(stats.right), "text-success"],
        ["Erros", count(stats.wrong), "text-destructive"],
        ["Aproveitamento", accuracy === null ? "—" : `${accuracy}%`, ""],
      ] as const).map(([label, value, tone]) => (
        <div key={label} className="paper-card min-w-0 p-3 sm:p-4">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className={cn("mt-1 font-display text-2xl tabular-nums", tone)}>{value}</dd>
        </div>
      ))}
    </dl>

    <article className="paper-card min-w-0 space-y-3 p-3 sm:p-5">
      <h3 className="font-semibold">Volume e aproveitamento</h3>
      <p className="text-sm text-muted-foreground">Barras: respostas. Linha: percentual de acertos. Só aparecem datas com atividade.</p>
      <div className="h-56 min-w-0 sm:h-64" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chart} margin={{ top: 6, right: 2, bottom: 2, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" minTickGap={14} />
            <YAxis yAxisId="volume" width={30} allowDecimals={false} tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" />
            <YAxis yAxisId="accuracy" orientation="right" width={35} domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" />
            <Tooltip labelFormatter={(v) => shortDate(String(v))} contentStyle={{ background: "var(--card)", borderColor: "var(--border)", color: "var(--foreground)" }} />
            <Bar yAxisId="volume" dataKey="total" name="Respostas" fill="var(--muted-foreground)" maxBarSize={28} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            <Line yAxisId="accuracy" dataKey="accuracy" name="Aproveitamento (%)" stroke="var(--primary-text)" strokeWidth={2} dot={chart.length < 8} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <details className="text-sm text-muted-foreground">
        <summary className="min-h-10 cursor-pointer py-2">Ver dados do gráfico</summary>
        <ul className="max-h-44 space-y-1 overflow-y-auto">
          {chart.map((r) => (
            <li key={r.date}>{shortDate(r.date)}: {count(r.total)} respostas · {r.accuracy}% de acerto</li>
          ))}
        </ul>
      </details>
    </article>

    <article className="paper-card min-w-0 space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Desempenho por tema</h3>
        <div role="group" aria-label="Agrupar detalhamento" className="flex flex-wrap gap-2">
          {(["area", "subject", ...(tagRows ? ["tags"] as const : [])] as const).map(mode => (
            <button key={mode} type="button" aria-pressed={mode === group} className={cn("chip min-h-10", mode === group && "chip-active")}
              onClick={() => { setGroup(mode); setExpanded(false); }}>
              {mode === "area" ? "Por área" : mode === "subject" ? "Por assunto" : "Por etiqueta"}
            </button>
          ))}
        </div>
      </div>
      <ul className="divide-y divide-border">
        {sorted.slice(0, expanded ? sorted.length : 8).map((r) => {
          const p = pct(r.right, r.total);
          return <li key={rowKey(r)} className="space-y-1.5 py-2.5 text-sm">
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
              <span className="min-w-0 break-words font-medium">
                {hasSubject(r) ? topicName(r.subject) : areaName(r.area)}
                {hasSubject(r) && <span className="block text-xs text-muted-foreground">{areaName(r.area)}</span>}
              </span>
              <span className="tabular-nums text-muted-foreground">{count(r.right)}/{count(r.total)} acertos · {p}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full rounded-full bg-success" style={{ width: `${p ?? 0}%` }} />
            </div>
          </li>;
        })}
      </ul>
      {sorted.length > 8 && (
        <button type="button" className="chip min-h-10" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Mostrar menos" : "Mostrar todos os temas"}
        </button>
      )}
    </article>
  </div>;
}
