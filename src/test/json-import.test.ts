import { describe, expect, it } from "vitest";
import { parseQuestionsJson } from "@/lib/json-import";

describe("parseQuestionsJson", () => {
  it("accepts string options and assigns letters", () => {
    const [q] = parseQuestionsJson(JSON.stringify([{ area: "Cardiologia", assunto: "HAS", enunciado: "X?", alternativas: ["a", "b"], resposta: "b" }]));
    expect(q!.options.map((o) => o.letter)).toEqual(["A", "B"]);
    expect(q!.answer).toBe("B");
    expect(q!.subject).toBe("HAS");
  });
  it("rejects answer not among options", () => {
    expect(() => parseQuestionsJson(JSON.stringify({ questions: [{ statement: "X", options: ["a", "b"], answer: "D" }] }))).toThrow();
  });
  it("rejects fewer than 2 options", () => {
    expect(() => parseQuestionsJson(JSON.stringify([{ statement: "X", options: ["a"] }]))).toThrow();
  });
});
