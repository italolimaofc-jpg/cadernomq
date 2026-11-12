import type { Question, Attempt } from "@/lib/store";

export type Win = 7 | 30 | 90 | 0;
export type Thr = { pace: number; crit: number; att: number; strong: number };
export const DEFAULT_THR: Thr = { pace: 150, crit: 50, att: 70, strong: 85 };
const THR_KEY = "painel-thresholds";
export function getThr(): Thr { try { return { ...DEFAULT_THR, ...JSON.parse(localStorage.getItem(THR_KEY) || "{}") }; } catch { return DEFAULT_THR; } }
export function setThr(t: Thr) { localStorage.setItem(THR_KEY, JSON.stringify(t)); }

export type Item = { q: Question; a: Attempt };

export function items(qs: Question[], at: Record<string, Attempt>, win: Win, now = Date.now()): Item[] {
  const min = win ? now - win * 86_400_000 : 0;
  return qs.flatMap((q) => {
    const a = at[q.id]; if (!a) return [];
    const h = a.hist?.length ? a.hist : [{ at: a.at, c: a.correct, s: a.selected, ms: a.ms }];
    return h.filter((x) => x.at >= min).map((x) => ({ q, a: { ...a, at: x.at, correct: x.c, selected: x.s, ms: x.ms ?? 0 } }));
  });
}

export function summary(list: Item[]) {
  const right = list.filter((i) => i.a.correct).length;
  const timed = list.filter((i) => (i.a.ms ?? 0) > 0);
  const ms = timed.reduce((s, i) => s + (i.a.ms ?? 0), 0);
  const days = new Set(list.map((i) => dayKey(i.a.at))).size;
  return { total: list.length, right, wrong: list.length - right, pct: list.length ? Math.round((right / list.length) * 100) : 0, ms, avg: timed.length ? ms / timed.length : 0, days };
}

export function dayKey(t: number) { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function weekKey(t: number) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dayKey(d.getTime()); }

export function timeline(list: Item[], weekly: boolean) {
  const m = new Map<string, { k: string; total: number; right: number; ms: number }>();
  for (const { a } of list) {
    const k = weekly ? weekKey(a.at) : dayKey(a.at);
    const r = m.get(k) ?? { k, total: 0, right: 0, ms: 0 };
    r.total++; if (a.correct) r.right++; r.ms += a.ms ?? 0; m.set(k, r);
  }
  return [...m.values()].sort((x, y) => x.k.localeCompare(y.k)).map((r) => ({
    data: r.k.slice(8, 10) + "/" + r.k.slice(5, 7), questões: r.total, precisão: Math.round((r.right / r.total) * 100), minutos: Math.round(r.ms / 60_000),
  }));
}

export type Diag = { name: string; total: number; pct: number; avg: number; recent?: number | undefined; old?: number | undefined };

export function diagnose(list: Item[], t: Thr = DEFAULT_THR, now = Date.now()) {
  const m = new Map<string, Item[]>();
  for (const i of list) { const k = i.q.subject || "Sem assunto"; m.set(k, [...(m.get(k) ?? []), i]); }
  const gAvg = summary(list).avg;
  const cut = now - 15 * 86_400_000;
  const rows: Diag[] = [...m].map(([name, l]) => {
    const s = summary(l);
    const rec = l.filter((i) => i.a.at >= cut), old = l.filter((i) => i.a.at < cut);
    return { name, total: s.total, pct: s.pct, avg: s.avg, recent: rec.length >= 3 ? summary(rec).pct : undefined, old: old.length >= 3 ? summary(old).pct : undefined };
  });
  const ok = rows.filter((r) => r.total >= 3);
  return {
    critical: ok.filter((r) => r.pct < t.crit).sort((a, b) => a.pct - b.pct),
    attention: ok.filter((r) => r.pct >= t.crit && r.pct < t.att).sort((a, b) => a.pct - b.pct),
    slow: ok.filter((r) => r.pct >= 60 && gAvg > 0 && r.avg > gAvg * 1.5).sort((a, b) => b.avg - a.avg),
    falling: ok.filter((r) => r.recent != null && r.old != null && r.old - r.recent >= 15),
    strong: ok.filter((r) => r.pct >= t.strong).sort((a, b) => b.pct - a.pct),
  };
}

export function fmtPace(ms: number) {
  if (!ms) return "—";
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, "0")}s` : `${s}s`;
}

export function fmtTime(ms: number) {
  const min = Math.round(ms / 60_000);
  if (ms > 0 && min === 0) return "<1 min";
  return min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}min` : `${min} min`;
}
