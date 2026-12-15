import { useId } from "react";
import { isNativeShell } from "@/lib/platform";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export default function DashboardPerformanceChart({
  chart,
  formatDate,
}: {
  chart: { date: string; total: number; accuracy: number | null }[];
  formatDate: (date: string) => string;
}) {
  const volumeGradient = useId();
  if (isNativeShell)
    return (
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chart} margin={{ top: 6, right: 2, bottom: 2, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="date"
            tickFormatter={formatDate}
            tick={{ fontSize: 10 }}
            stroke="var(--muted-foreground)"
            minTickGap={14}
          />
          <YAxis
            yAxisId="volume"
            width={30}
            allowDecimals={false}
            tick={{ fontSize: 10 }}
            stroke="var(--muted-foreground)"
          />
          <YAxis
            yAxisId="accuracy"
            orientation="right"
            width={35}
            domain={[0, 100]}
            tickFormatter={(v: number) => `${v}%`}
            tick={{ fontSize: 10 }}
            stroke="var(--muted-foreground)"
          />
          <Tooltip
            labelFormatter={(v) => formatDate(String(v))}
            contentStyle={{
              background: "var(--card)",
              borderColor: "var(--border)",
              color: "var(--foreground)",
            }}
          />
          <Bar
            yAxisId="volume"
            dataKey="total"
            name="Respostas"
            fill="var(--muted-foreground)"
            maxBarSize={28}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
          <Line
            yAxisId="accuracy"
            dataKey="accuracy"
            name="Aproveitamento (%)"
            stroke="var(--primary-text)"
            strokeWidth={2}
            dot={chart.length < 8}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-end gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-3.5 rounded-xs bg-[var(--chart-volume)]"
            aria-hidden="true"
          />
          Questões respondidas
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex items-center" aria-hidden="true">
            <span className="h-0.5 w-3 bg-primary" />
            <span className="size-2 rounded-full border border-primary bg-foreground" />
            <span className="h-0.5 w-3 bg-primary" />
          </span>
          Percentual de acerto
        </span>
      </div>
      <div className="h-44 min-w-0 sm:h-52">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chart} margin={{ top: 8, right: 4, bottom: 2, left: -6 }}>
            <defs>
              <linearGradient id={volumeGradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-volume)" stopOpacity={0.95} />
                <stop offset="100%" stopColor="var(--chart-volume-end)" stopOpacity={0.55} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.65} />
            <XAxis
              dataKey="date"
              tickFormatter={formatDate}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              axisLine={{ stroke: "var(--border)" }}
              tickLine={false}
              minTickGap={14}
            />
            <YAxis
              yAxisId="volume"
              width={34}
              domain={[0, (max: number) => Math.max(2, max)]}
              allowDecimals={false}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              yAxisId="accuracy"
              orientation="right"
              width={40}
              domain={[0, 100]}
              tickFormatter={(v: number) => `${v}%`}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              labelFormatter={(v) => formatDate(String(v))}
              contentStyle={{
                background: "var(--card)",
                borderColor: "var(--border)",
                borderRadius: "0.75rem",
                color: "var(--foreground)",
                fontSize: "0.8125rem",
              }}
            />
            <Bar
              yAxisId="volume"
              dataKey="total"
              name="Questões respondidas"
              fill={`url(#${volumeGradient})`}
              maxBarSize={32}
              radius={[5, 5, 0, 0]}
              isAnimationActive={false}
            />
            <Line
              yAxisId="accuracy"
              type="monotone"
              dataKey="accuracy"
              name="Percentual de acerto (%)"
              stroke="var(--primary)"
              strokeWidth={2}
              dot={{
                r: 3.5,
                fill: "var(--foreground)",
                stroke: "var(--primary)",
                strokeWidth: 1.5,
              }}
              activeDot={{
                r: 5,
                fill: "var(--foreground)",
                stroke: "var(--primary)",
                strokeWidth: 2,
              }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
