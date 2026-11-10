import { describe, expect, it } from "vitest";
import { findDuplicateGroups, splitNew } from "@/lib/duplicates";

const a = { id: "1", statement: "Qual  é a capital?", options: [{ letter: "A", text: "Recife" }], answer: "A" };

describe("duplicates", () => {
  it("treats spacing/case differences as the same question", () => {
    expect(splitNew([{ ...a, statement: "qual é a CAPITAL? " }], [a]).repeated).toHaveLength(1);
  });
  it("different answer is not a duplicate", () => {
    expect(splitNew([{ ...a, answer: "B" }], [a]).fresh).toHaveLength(1);
  });
  it("different options is not a duplicate", () => {
    expect(splitNew([{ ...a, options: [{ letter: "A", text: "Olinda" }] }], [a]).fresh).toHaveLength(1);
  });
  it("keeps the copy with history", () => {
    const g = findDuplicateGroups([a, { ...a, id: "2" }], (q) => (q.id === "2" ? 1 : 0));
    expect(g[0]!.keep.id).toBe("2");
    expect(g[0]!.remove.map((q) => q.id)).toEqual(["1"]);
  });
});
