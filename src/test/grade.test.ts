import { describe, expect, it } from "vitest";
import { grade, questionType, type Question } from "@/lib/store";

const base = { id: "1", source: "x", area: "A", subject: "S", statement: "Q", explanation: null, images: [] as string[] };
const vf: Question = { ...base, options: ["a", "b", "c", "d", "e"].map((t, i) => ({ letter: String(i + 1), text: t })), answer: "VFVVF" };
const disc: Question = { ...base, options: [], answer: null };

describe("grade", () => {
  it("detects V/F por afirmações", () => expect(questionType(vf)).toBe("V/F"));
  it("V/F counts as right only when every item matches", () => {
    expect(grade(vf, "VFVVF").correct).toBe(true);
    const g = grade(vf, "VFVVV");
    expect(g.correct).toBe(false);
    expect([g.hits, g.total]).toEqual([4, 5]);
  });
  it("discursiva uses self-assessment; parcial is not a hit", () => {
    expect(grade(disc, "acertou").correct).toBe(true);
    expect(grade(disc, "parcial")).toMatchObject({ correct: false, result: "parcial" });
  });
});
