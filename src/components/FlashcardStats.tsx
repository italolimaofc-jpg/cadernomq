import { useMemo } from "react";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import type { Flashcard } from "@/lib/flashcards";

const MASTERY = [
  { k: "dominado", l: "Dominados", c: "var(--success)" },
  { k: "aprendendo", l: "Aprendendo", c: "var(--muted-foreground)" },
  { k: "dificil", l: "Difíceis", c: "var(--destructive)" },
  { k: "novo", l: "Novos", c: "var(--info-text)" },
];
const tip = { contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--popover-foreground)" }, labelStyle: { color: "var(--muted-foreground)" }, itemStyle: { color: "var(--popover-foreground)" }, cursor: { fill: "var(--muted)", fillOpacity: 0.4 } };

export function FlashcardStats({ cards }: { cards: Flashcard[] }) {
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
    <div className="grid gap-4 md:grid-cols-2">
      <div className="paper-card p-4">
        <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">Domínio dos cartões</p>
        <ResponsiveContainer width="100%" height={220}>
          <PieChart>
            <Pie data={pie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} stroke="var(--card)" strokeWidth={2}>{pie.map((p) => <Cell key={p.name} fill={p.c} />)}</Pie>
            <Tooltip {...tip} /><Legend />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="paper-card p-4">
        <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">Revisões nos próximos 7 dias</p>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={days}>
            <XAxis dataKey="name" stroke="var(--muted-foreground)" />
            <YAxis allowDecimals={false} stroke="var(--muted-foreground)" />
            <Tooltip {...tip} />
            <Bar dataKey="cartões" fill="var(--info-text)" />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="paper-card p-4 md:col-span-2">
        <p className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">Evolução por disciplina</p>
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
      </div>
    </div>
  );
}
