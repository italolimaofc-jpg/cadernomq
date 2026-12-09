import { describe, expect, it } from "vitest";
import { notebookName, parseNotebookPayload, sameNotebookQuestion } from "@/lib/notebooks";

describe("cadernos da conta", () => {
  const pub = { bank: "public", questionId: "q1" } as const;
  const priv = { bank: "private", questionId: "q1" } as const;
  const inbox = { id: "default", name: "Questões salvas", isDefault: true, questions: [pub, priv] };

  it("preserva a ordem do servidor e distingue os bancos mesmo com IDs iguais", () => {
    const notes = { id: "other", name: "Revisão", isDefault: false, questions: [] };
    expect(parseNotebookPayload([inbox, notes])).toEqual([inbox, notes]);
    expect(sameNotebookQuestion(pub, priv)).toBe(false);
    expect(sameNotebookQuestion(pub, { ...pub })).toBe(true);
  });

  it("não apresenta estados de carga inválidos como se a conta estivesse vazia", () => {
    expect(() => parseNotebookPayload(null)).toThrow("Não foi possível carregar");
    expect(() => parseNotebookPayload([])).toThrow("Não foi possível carregar");
    expect(() => parseNotebookPayload([{ ...inbox, questions: [pub, pub] }])).toThrow("Não foi possível carregar");
  });

  it("normaliza espaços sem cortar o nome", () => {
    expect(notebookName("  Uma   revisão ")).toBe("Uma revisão");
    expect(notebookName("x".repeat(61))).toHaveLength(61);
  });
});
