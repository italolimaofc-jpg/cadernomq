import { type CSSProperties, useEffect, useId, useRef, useState } from "react";
import { isNativeShell } from "@/lib/platform";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type Props = {
  chart: { date: string; total: number; accuracy: number | null }[];
  formatDate: (date: string) => string;
};

export default function DashboardPerformanceChart({ chart, formatDate }: Props) {
  if (!isNativeShell) return <WebPerformanceChart chart={chart} formatDate={formatDate} />;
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
}

function WebPerformanceChart({ chart, formatDate }: Props) {
  const volumeGradient = useId();
  const container = useRef<HTMLDivElement>(null);
  const [fase, setFase] = useState<"aguardando" | "entrou" | "pronto">("aguardando");

  useEffect(() => {
    const node = container.current;
    if (!node || fase === "pronto") return;
    if (fase === "entrou") {
      const timeout = window.setTimeout(() => setFase("pronto"), 1050);
      return () => window.clearTimeout(timeout);
    }
    if (typeof IntersectionObserver === "undefined") {
      setFase("entrou");
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setFase("entrou");
      observer.disconnect();
    }, { threshold: 0.16 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [fase]);

  return (
    <div ref={container} className="dashboard-study-chart space-y-3 rounded-xl border border-border bg-card px-3 py-4 sm:px-5"
      data-chart-plot={fase}>
      <div className="flex flex-wrap items-center justify-end gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-3.5 rounded-xs bg-[var(--chart-volume)]"
            aria-hidden="true"
          />
          Respostas
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex items-center" aria-hidden="true">
            <span className="h-0.5 w-3 bg-[var(--chart-accuracy)]" />
            <span className="size-2 rounded-full bg-[var(--chart-accuracy)]" />
            <span className="h-0.5 w-3 bg-[var(--chart-accuracy)]" />
          </span>
          Aproveitamento
        </span>
      </div>
      <div className="h-44 min-w-0 sm:h-52">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chart} margin={{ top: 8, right: 4, bottom: 2, left: -6 }}>
            <defs>
              <linearGradient id={volumeGradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-volume)" />
                <stop offset="100%" stopColor="var(--chart-volume-end)" />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.85} strokeDasharray="3 5" />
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
            >
              {chart.map(({ date }, index) => (
                <Cell key={date} style={{ "--chart-bar-delay": `${Math.round(220 * index / Math.max(1, chart.length - 1))}ms` } as CSSProperties} />
              ))}
            </Bar>
            <Line
              yAxisId="accuracy"
              type="linear"
              dataKey="accuracy"
              name="Percentual de acerto (%)"
              stroke="var(--chart-accuracy)"
              strokeWidth={2}
              dot={{
                r: 3.5,
                fill: "var(--chart-accuracy)",
                stroke: "none",
              }}
              activeDot={{
                r: 5,
                fill: "var(--chart-accuracy)",
                stroke: "var(--card)",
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
