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

describe("true/false questions", () => {
  it("builds Certo/Errado options from tipo vf", () => {
    const [q] = parseQuestionsJson(JSON.stringify([{ tipo: "vf", enunciado: "A terra é redonda.", resposta: "Verdadeiro" }]));
    expect(q!.options.map((o) => o.letter)).toEqual(["C", "E"]);
    expect(q!.answer).toBe("C");
  });
  it("accepts boolean answer without alternativas", () => {
    const [q] = parseQuestionsJson(JSON.stringify([{ enunciado: "X", resposta: false }]));
    expect(q!.answer).toBe("E");
  });
});

describe("json images", () => {
  it("keeps http and data image links, drops others", () => {
    const [q] = parseQuestionsJson(JSON.stringify([{ enunciado: "x", alternativas: ["a", "b"], imagens: ["https://e.com/a.png", "data:image/png;base64,AA", "ftp://x"] }]));
    expect(q!.images).toEqual(["https://e.com/a.png", "data:image/png;base64,AA"]);
  });
});

describe("new question types", () => {
  it("imports V/F with 4 statements as numbered items and a sequence answer", () => {
    const [q] = parseQuestionsJson(JSON.stringify([{ tipo: "vf", enunciado: "Julgue", afirmacoes: ["a", "b", "c", "d"], resposta: "VFVF" }]));
    expect(q!.options.map((o) => o.letter)).toEqual(["1", "2", "3", "4"]);
    expect(q!.answer).toBe("VFVF");
  });
  it("rejects V/F with 3 statements", () => {
    expect(() => parseQuestionsJson(JSON.stringify([{ tipo: "vf", enunciado: "J", afirmacoes: ["a", "b", "c"], resposta: "VFV" }]))).toThrow();
  });
  it("imports discursiva with model answer and no options", () => {
    const [q] = parseQuestionsJson(JSON.stringify([{ tipo: "discursiva", enunciado: "Explique", resposta_modelo: "Porque sim" }]));
    expect(q!.options).toEqual([]);
    expect(q!.explanation).toBe("Porque sim");
  });
});
