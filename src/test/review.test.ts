import { describe, it, expect } from "vitest";
import { nextStreak, inReview } from "@/lib/review";

const H = 3_600_000;
const wrong = { selected: "A", correct: false, at: 0 };

describe("revisão de erros espaçada", () => {
  it("primeiro acerto após erro conta 1", () => {
    expect(nextStreak(wrong, true, 24, 1000).streak).toBe(1);
  });
  it("acerto antes do intervalo não conta", () => {
    const a = { selected: "B", correct: true, at: 0, streak: 1, streakAt: 0 };
    expect(nextStreak(a, true, 24, 10 * H).streak).toBe(1);
  });
  it("acerto após o intervalo soma", () => {
    const a = { selected: "B", correct: true, at: 0, streak: 1, streakAt: 0 };
    expect(nextStreak(a, true, 24, 24 * H).streak).toBe(2);
  });
  it("erro zera a sequência", () => {
    const a = { selected: "B", correct: true, at: 0, streak: 1, streakAt: 0 };
    expect(nextStreak(a, false, 24).streak).toBe(0);
  });
  it("sai da lista só ao atingir a meta", () => {
    expect(inReview({ selected: "B", correct: true, at: 0, streak: 1 }, 2)).toBe(true);
    expect(inReview({ selected: "B", correct: true, at: 0, streak: 2 }, 2)).toBe(false);
  });
});
