import type { Attempt, Question } from "./store";

export type DashboardPeriod = 7 | 30 | 84 | 90 | 0;

export type DashboardEvent = {
  questionId: string;
  area: string;
  subject: string;
  at: number;
  correct: boolean;
  ms: number;
};

type QuestionTopic = Pick<Question, "id" | "area" | "subject">;
type EventSnapshot = { at: number; correct: boolean; ms?: unknown; hist?: unknown };

type Counts = { total: number; right: number; wrong: number; ms: number };
export type DashboardTopic = Counts & { area: string; subject: string };
export type DashboardArea = Counts & { area: string };
export type DashboardDay = Counts & { date: string };
export type DashboardPerformance = Counts & {
  topics: DashboardTopic[];
  areas: DashboardArea[];
  days: DashboardDay[];
};

const validTime = (at: unknown): at is number =>
  typeof at === "number" && Number.isFinite(at) && Number.isFinite(new Date(at).getTime());
const duration = (ms: unknown) => typeof ms === "number" && Number.isFinite(ms) ? Math.max(0, ms) : 0;

/** Persisted history includes the latest answer. Use the snapshot only as a legacy fallback. */
export function performanceEventsForQuestion(question: QuestionTopic, snapshot: EventSnapshot): DashboardEvent[] {
  const fields = { questionId: question.id, area: question.area, subject: question.subject };
  const history = Array.isArray(snapshot.hist) ? snapshot.hist : [];
  const events: DashboardEvent[] = [];
  for (const item of history) {
    if (!item || typeof item !== "object") continue;
    const { at, c, ms } = item as Record<string, unknown>;
    if (!validTime(at) || typeof c !== "boolean") continue;
    events.push({ ...fields, at, correct: c, ms: duration(ms) });
  }
  if (events.length) return events;
  return validTime(snapshot.at)
    ? [{ ...fields, at: snapshot.at, correct: snapshot.correct, ms: duration(snapshot.ms) }]
    : [];
}

export function privatePerformanceEvents(
  questions: readonly QuestionTopic[],
  attempts: Readonly<Record<string, Attempt>>,
): DashboardEvent[] {
  return questions.flatMap(q => {
    const attempt = attempts[q.id];
    return attempt ? performanceEventsForQuestion(q, attempt) : [];
  });
}

function localDate(at: number) {
  const day = new Date(at);
  return `${String(day.getFullYear()).padStart(4, "0")}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
}

const zero = (): Counts => ({ total: 0, right: 0, wrong: 0, ms: 0 });
const order = new Intl.Collator("pt-BR");

function accumulate(target: Counts, e: DashboardEvent) {
  target.total++;
  if (e.correct) target.right++;
  else target.wrong++;
  target.ms += duration(e.ms);
}

export function buildPerformance(
  events: readonly DashboardEvent[], period: DashboardPeriod, now = Date.now(),
): DashboardPerformance {
  const first = new Date(now);
  first.setHours(0, 0, 0, 0);
  if (period) first.setDate(first.getDate() - (period - 1));
  const start = period ? first.getTime() : -Infinity;
  const totals = zero();
  const areas = new Map<string, DashboardArea>();
  const topics = new Map<string, DashboardTopic>();
  const days = new Map<string, DashboardDay>();
  for (const e of events) {
    if (!validTime(e.at) || e.at < start || e.at > now) continue;
    accumulate(totals, e);
    const area = areas.get(e.area) ?? { ...zero(), area: e.area };
    accumulate(area, e);
    areas.set(e.area, area);
    const key = JSON.stringify([e.area, e.subject]);
    const topic = topics.get(key) ?? { ...zero(), area: e.area, subject: e.subject };
    accumulate(topic, e);
    topics.set(key, topic);
    const date = localDate(e.at);
    const day = days.get(date) ?? { ...zero(), date };
    accumulate(day, e);
    days.set(date, day);
  }
  return {
    ...totals,
    topics: [...topics.values()].sort((a, b) =>
      b.total - a.total || order.compare(a.subject, b.subject) || order.compare(a.area, b.area),
    ),
    areas: [...areas.values()].sort((a, b) => b.total - a.total || order.compare(a.area, b.area)),
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}
