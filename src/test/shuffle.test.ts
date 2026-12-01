import { describe, expect, it } from "vitest";
import { orderByIds, shuffle } from "@/lib/shuffle";

describe("question shuffling", () => {
  it("changes order without losing or duplicating questions", () => {
    const ids = ["1", "2", "3", "4"];
    const result = shuffle(ids, () => 0);
    expect(result).toEqual(["2", "3", "4", "1"]);
    expect([...result].sort()).toEqual(ids);
    expect(ids).toEqual(["1", "2", "3", "4"]);
  });
  it("keeps saved answers and the shuffled order after answering", () => {
    const questions = [{ id: "1", subject: "A" }, { id: "2", subject: "B" }, { id: "3", subject: "A" }];
    const answers: Record<string, { selected: string; correct: boolean }> = { "1": { selected: "C", correct: true } };
    const ids = shuffle(questions.map((q) => q.id), () => 0);
    const result = orderByIds(questions, ids);
    expect(result.map((q) => q.id)).toEqual(["2", "3", "1"]);
    expect(answers[result[2]?.id ?? ""]).toEqual({ selected: "C", correct: true });
    expect(orderByIds([...questions].reverse(), ids).map((q) => q.id)).toEqual(ids);
  });
  it("excludes filtered-out IDs and appends newly added questions", () => {
    expect(orderByIds([{ id: "3" }, { id: "4" }, { id: "2" }], ["2", "1", "3"]).map((q) => q.id)).toEqual(["2", "3", "4"]);
  });
});