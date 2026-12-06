import { describe, expect, it } from "vitest";
import { buildPerformance, performanceEventsForQuestion, privatePerformanceEvents, type DashboardEvent } from "@/lib/dashboard-performance";
import type { Attempt } from "@/lib/store";

const question = { id: "p", area: "Pediatria", subject: "Crescimento" };
const now = new Date(2026, 11, 6, 12).getTime();
const first = new Date(2026, 10, 30, 0).getTime();

describe("desempenho do painel", () => {
  it("usa as tentativas retidas e não recopia o snapshot nem soma o tempo acumulado", () => {
    const latest: Attempt = {
      at: now + 1,
      selected: "A",
      correct: true,
      ms: 12500,
      hist: [{ at: first, c: false, s: "B" }, { at: now, c: true, s: "A", ms: 4500 }],
    };
    const events = privatePerformanceEvents([question], { p: latest });
    expect(events.map(({ at, correct, ms }) => ({ at, correct, ms }))).toEqual([
      { at: first, correct: false, ms: 0 },
      { at: now, correct: true, ms: 4500 },
    ]);
    expect(performanceEventsForQuestion(question, { at: now, correct: false, ms: 1000, hist: [null, { at: now, c: "" }] }))
      .toEqual([{ questionId: "p", area: "Pediatria", subject: "Crescimento", at: now, correct: false, ms: 1000 }]);
  });

  it("aplica um único período local aos totais, série diária e detalhamento por área/assunto", () => {
    const seed: DashboardEvent = {
      questionId: "p", area: "Pediatria", subject: "Crescimento", at: first, correct: true, ms: 800,
    };
    const second = { ...seed, questionId: "c", area: "Cardiologia", correct: false, ms: 400, at: now };
    const events = [seed, { ...seed, at: first - 1 }, second, { ...second, at: now + 1 }];
    const week = buildPerformance(events, 7, now);
    expect(week).toMatchObject({ total: 2, right: 1, wrong: 1, ms: 1200 });
    expect(week.days).toEqual([
      { date: "2026-11-30", total: 1, right: 1, wrong: 0, ms: 800 },
      { date: "2026-12-06", total: 1, right: 0, wrong: 1, ms: 400 },
    ]);
    expect(week.topics.map(v => [v.area, v.subject, v.total])).toEqual([
      ["Cardiologia", "Crescimento", 1], ["Pediatria", "Crescimento", 1],
    ]);
    expect(week.areas.map(v => [v.area, v.total])).toEqual([["Cardiologia", 1], ["Pediatria", 1]]);
    expect(buildPerformance(events, 30, now).total).toBe(3);
    expect(buildPerformance(events, 0, now).total).toBe(3);
  });
});
