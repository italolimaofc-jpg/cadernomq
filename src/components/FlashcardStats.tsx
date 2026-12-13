import { useMemo } from "react";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import type { FlashcardOverview } from "@/lib/flashcards";

const MASTERY = [
  { k: "dominado", l: "Dominados", c: "var(--success)" },
  { k: "aprendendo", l: "Aprendendo", c: "var(--muted-foreground)" },
  { k: "dificil", l: "Difíceis", c: "var(--destructive)" },
  { k: "novo", l: "Novos", c: "var(--info-text)" },
];
const tip = { contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--popover-foreground)" }, labelStyle: { color: "var(--muted-foreground)" }, itemStyle: { color: "var(--popover-foreground)" }, cursor: { fill: "var(--muted)", fillOpacity: 0.4 } };

export function FlashcardStats({ cards }: { cards: FlashcardOverview[] }) {
  const { pie, days, areas } = useMemo(() => {
    const pie = MASTERY.map((m) => ({ name: m.l, value: cards.filter((c) => (m.k === "dificil" ? c.mastery.startsWith("dif") : c.mastery === m.k)).length, c: m.c }));
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const days = Array.from({ length: 7 }, (_, i) => ({ name: i === 0 ? "Hoje" : `+${i}d`, cartões: 0 }));
    for (const c of cards) {
      const t = c.next_due ? Date.parse(c.next_due) : 0;
      const i = Math.max(0, Math.floor((t - start.getTime()) / 86_400_000));
      if (i < 7) days[i]!.cartões++;
    }
    const m = new Map<string, { name: string; total: number; dominados: number }>();
    for (const c of cards) {
      const r = m.get(c.area) ?? { name: c.area, total: 0, dominados: 0 };
      r.total++; if (c.mastery === "dominado") r.dominados++;
      m.set(c.area, r);
    }
    return { pie, days, areas: [...m.values()].sort((a, b) => b.total - a.total).slice(0, 10) };
  }, [cards]);

  if (!cards.length) return <p className="text-sm text-muted-foreground">Crie flashcards para ver estatísticas.</p>;
  return (
    <div className="grid min-w-0 gap-5 md:grid-cols-2">
      <div className="min-w-0 border-t border-border pt-3">
        <h3 className="mb-2 text-sm font-semibold">Domínio dos cartões</h3>
        <ResponsiveContainer width="100%" height={220}>
          <PieChart>
            <Pie data={pie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} stroke="var(--card)" strokeWidth={2}>{pie.map((p) => <Cell key={p.name} fill={p.c} aria-label={`${p.name}: ${p.value}`} />)}</Pie>
            <Tooltip {...tip} /><Legend />
          </PieChart>
        </ResponsiveContainer>
        <details className="text-sm text-muted-foreground">
          <summary className="min-h-11 cursor-pointer py-2">Ver dados do gráfico</summary>
          <ul className="space-y-1">
            {pie.map((item) => <li key={item.name}>{item.name}: {item.value}</li>)}
          </ul>
        </details>
      </div>
      <div className="min-w-0 border-t border-border pt-3">
        <h3 className="mb-2 text-sm font-semibold">Revisões nos próximos 7 dias</h3>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={days}>
            <XAxis dataKey="name" stroke="var(--muted-foreground)" />
            <YAxis allowDecimals={false} stroke="var(--muted-foreground)" />
            <Tooltip {...tip} />
            <Bar dataKey="cartões" fill="var(--info-text)" />
          </BarChart>
        </ResponsiveContainer>
        <details className="text-sm text-muted-foreground">
          <summary className="min-h-11 cursor-pointer py-2">Ver agenda em texto</summary>
          <ul className="space-y-1">
            {days.map((day) => <li key={day.name}>{day.name}: {day.cartões}</li>)}
          </ul>
        </details>
      </div>
      <div className="min-w-0 border-t border-border pt-3 md:col-span-2">
        <h3 className="mb-2 text-sm font-semibold">Evolução por disciplina</h3>
        <ResponsiveContainer width="100%" height={Math.max(160, areas.length * 40)}>
          <BarChart data={areas} layout="vertical">
            <XAxis type="number" allowDecimals={false} stroke="var(--muted-foreground)" />
            <YAxis type="category" dataKey="name" width={120} stroke="var(--muted-foreground)" />
            <Tooltip {...tip} />
            <Legend />
            <Bar dataKey="total" name="Total" fill="var(--muted-foreground)" />
            <Bar dataKey="dominados" name="Dominados" fill="var(--success)" />
          </BarChart>
        </ResponsiveContainer>
        <details className="text-sm text-muted-foreground">
          <summary className="min-h-11 cursor-pointer py-2">Ver evolução em texto</summary>
          <ul className="space-y-1">
            {areas.map((area) => <li key={area.name}>{area.name}: {area.dominados} de {area.total} dominados</li>)}
          </ul>
        </details>
      </div>
    </div>
  );
}
