import { describe, expect, it } from "vitest";
import { notebookBatchRows, notebookName, notebookSearch, parseNotebookPayload, sameNotebookQuestion } from "@/lib/notebooks";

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
  it("busca pelo título sem distinguir caixa ou acentos", () => {
    expect(notebookSearch("  Revisão de Português  ")).toContain(notebookSearch("REVISAO"));
    expect(notebookSearch("PORTUGUÊS")).toBe("portugues");
  });
  it("prepara a seleção sem duplicatas e usa a coluna do banco correto", () => {
    expect(notebookBatchRows("conta", "caderno", "public", ["q1", "q1", "q2"])).toEqual({
      onConflict: "notebook_id,public_question_id",
      rows: [
        { user_id: "conta", notebook_id: "caderno", public_question_id: "q1" },
        { user_id: "conta", notebook_id: "caderno", public_question_id: "q2" },
      ],
    });
    expect(notebookBatchRows("conta", "caderno", "private", ["q1"])).toEqual({
      onConflict: "notebook_id,private_question_id",
      rows: [{ user_id: "conta", notebook_id: "caderno", private_question_id: "q1" }],
    });
  });
});
