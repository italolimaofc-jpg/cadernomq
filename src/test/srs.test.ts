import { describe, expect, it } from "vitest";
import { schedule, NEW_SRS, isDue, reviewIntervalLabel } from "@/lib/srs";

const DAY = 24 * 60 * 60_000;
const NOW = 1_800_000_000_000;

describe("schedule (repetição espaçada)", () => {
  it("primeira resposta 'sei' agenda revisão em 1 dia", () => {
    const s = schedule(NEW_SRS, "sei", NOW);
    expect(s.intervalDays).toBe(1);
    expect(s.nextDue).toBe(NOW + DAY);
    expect(s.reps).toBe(1);
    expect(s.mastery).toBe("aprendendo");
  });

  it("segunda resposta 'sei' agenda em 3 dias", () => {
    const s1 = schedule(NEW_SRS, "sei", NOW);
    const s2 = schedule(s1, "sei", NOW);
    expect(s2.intervalDays).toBe(3);
  });

  it("'nao_sei' zera o progresso e revisa em 10 minutos", () => {
    const s = schedule(
      { intervalDays: 10, ease: 2.5, reps: 4, mastery: "dominado" },
      "nao_sei",
      NOW,
    );
    expect(s.reps).toBe(0);
    expect(s.intervalDays).toBe(0);
    expect(s.nextDue).toBe(NOW + 10 * 60_000);
    expect(s.mastery).toBe("dificil");
    expect(s.ease).toBeCloseTo(2.3);
  });

  it("'dificil' usa intervalo intermediário de pelo menos 1 dia", () => {
    const s = schedule(NEW_SRS, "dificil", NOW);
    expect(s.intervalDays).toBe(1);
    expect(s.nextDue).toBe(NOW + DAY);
  });

  it("marca como dominado após 3 'sei' com intervalo >= 7 dias", () => {
    let s = schedule(NEW_SRS, "sei", NOW);
    s = schedule(s, "sei", NOW);
    s = schedule(s, "sei", NOW);
    expect(s.reps).toBe(3);
    expect(s.intervalDays).toBeGreaterThanOrEqual(7);
    expect(s.mastery).toBe("dominado");
  });

  it("isDue: cartão novo ou vencido entra na revisão", () => {
    expect(isDue(null, NOW)).toBe(true);
    expect(isDue(NOW - 1, NOW)).toBe(true);
    expect(isDue(NOW + DAY, NOW)).toBe(false);
  });
});

describe("intervalo exibido na revisão", () => {
  it("usa os mesmos três resultados do agendador para cartão novo", () => {
    expect(reviewIntervalLabel(NEW_SRS, "nao_sei")).toBe("10 min");
    expect(reviewIntervalLabel(NEW_SRS, "dificil")).toBe("1 dia");
    expect(reviewIntervalLabel(NEW_SRS, "sei")).toBe("1 dia");
  });
  it("deriva o intervalo do estado de um cartão já revisado, sem alterá-lo", () => {
    const state = { intervalDays: 10, ease: 2.5, reps: 3, mastery: "dominado" as const };
    expect(reviewIntervalLabel(state, "sei")).toBe("25 dias");
    expect(reviewIntervalLabel(state, "dificil")).toBe("12 dias");
    expect(reviewIntervalLabel(state, "nao_sei")).toBe("10 min");
    expect(state).toEqual({ intervalDays: 10, ease: 2.5, reps: 3, mastery: "dominado" });
  });
  it("respeita o estado inicial quando o cartão ainda é novo", () => {
    expect(
      reviewIntervalLabel({ intervalDays: 15, ease: 3, reps: 4, mastery: "novo" }, "sei"),
    ).toBe("1 dia");
  });
});
