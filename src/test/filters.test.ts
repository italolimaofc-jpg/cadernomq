import { describe, expect, it } from "vitest";
import { filterQuestions, sortQuestions } from "@/lib/filters";
import type { Question } from "@/lib/store";

const mk = (id: string, p: Partial<Question> = {}): Question => ({ id, source: "x", area: "A", subject: "S", statement: "", options: [{ letter: "A", text: "a" }, { letter: "B", text: "b" }], answer: "A", explanation: null, images: [], ...p } as Question);
const vf = [{ letter: "V", text: "V" }, { letter: "F", text: "F" }];
const qs = [mk("1"), mk("2", { options: vf, difficulty: "Difícil" }), mk("3", { difficulty: "Fácil" })];
const att = { "1": { selected: "A", correct: true, at: 0 } };
const base = { area: "Todos", types: [], subjects: [], status: "Todas" as const };

describe("filters", () => {
  it("type filter works without a subject chosen", () => {
    expect(filterQuestions(qs, att, { ...base, types: ["Certo ou Errado"] }).map((q) => q.id)).toEqual(["2"]);
  });
  it("status filter", () => {
    expect(filterQuestions(qs, att, { ...base, status: "Respondidas" }).map((q) => q.id)).toEqual(["1"]);
    expect(filterQuestions(qs, att, { ...base, status: "Não respondidas" }).map((q) => q.id)).toEqual(["2", "3"]);
  });
  it("sorts by difficulty", () => {
    expect(sortQuestions(qs, att, "dif-asc").map((q) => q.id)).toEqual(["3", "2", "1"]);
    expect(sortQuestions(qs, att, "dif-desc").map((q) => q.id)).toEqual(["2", "3", "1"]);
  });
});
