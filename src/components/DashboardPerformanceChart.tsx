import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export default function DashboardPerformanceChart({ chart, formatDate }: {
  chart: { date: string; total: number; accuracy: number | null }[];
  formatDate: (date: string) => string;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={chart} margin={{ top: 6, right: 2, bottom: 2, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="date" tickFormatter={formatDate} tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" minTickGap={14} />
        <YAxis yAxisId="volume" width={30} allowDecimals={false} tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" />
        <YAxis yAxisId="accuracy" orientation="right" width={35} domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} tick={{ fontSize: 10 }} stroke="var(--muted-foreground)" />
        <Tooltip labelFormatter={(v) => formatDate(String(v))} contentStyle={{ background: "var(--card)", borderColor: "var(--border)", color: "var(--foreground)" }} />
        <Bar yAxisId="volume" dataKey="total" name="Respostas" fill="var(--muted-foreground)" maxBarSize={28} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        <Line yAxisId="accuracy" dataKey="accuracy" name="Aproveitamento (%)" stroke="var(--primary-text)" strokeWidth={2} dot={chart.length < 8} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
