import { beforeEach, describe, expect, it, vi } from "vitest";
import { createNotebook, DEFAULT_NOTEBOOK_ID, deleteNotebook, notebookName, readNotebooks, renameNotebook, setNotebookQuestion, updateNotebooks } from "@/lib/notebooks";

describe("cadernos pessoais", () => {
  beforeEach(() => localStorage.clear());

  it("isola contas e mantém referências sem duplicação, distinguindo os bancos", () => {
    const id = createNotebook("a", "Revisão");
    const pub = { bank: "public", questionId: "xyz" } as const;
    const priv = { bank: "private", questionId: "xyz" } as const;
    setNotebookQuestion("a", id, pub, true);
    setNotebookQuestion("a", id, pub, true);
    setNotebookQuestion("a", id, priv, true);
    const a = readNotebooks(localStorage.getItem("cadernomq:notebooks:v1:a"));
    const b = readNotebooks(localStorage.getItem("cadernomq:notebooks:v1:b"));
    expect(a.find(notebook => notebook.id === id)?.questions).toEqual([pub, priv]);
    expect(b).toMatchObject([{ id: DEFAULT_NOTEBOOK_ID, questions: [] }]);
    setNotebookQuestion("a", id, pub, false);
    expect(readNotebooks(localStorage.getItem("cadernomq:notebooks:v1:a")).at(-1)?.questions).toEqual([priv]);
  });

  it("cria, renomeia e exclui cadernos sem mexer em outra coleção", () => {
    const ref = { bank: "public", questionId: "q" } as const;
    const id = createNotebook("a", "  Teste   inicial ", ref);
    setNotebookQuestion("a", DEFAULT_NOTEBOOK_ID, ref, true);
    expect(notebookName("  Teste   inicial ")).toBe("Teste inicial");
    expect(() => createNotebook("a", "teste inicial")).toThrow("Já existe");
    renameNotebook("a", id, "Outro");
    expect(readNotebooks(localStorage.getItem("cadernomq:notebooks:v1:a")).at(-1)?.name).toBe("Outro");
    deleteNotebook("a", id);
    deleteNotebook("a", DEFAULT_NOTEBOOK_ID);
    expect(readNotebooks(localStorage.getItem("cadernomq:notebooks:v1:a"))).toMatchObject([{ id: DEFAULT_NOTEBOOK_ID, questions: [ref] }]);
  });

  it("reconstrói o caderno padrão e descarta registros inválidos", () => {
    expect(readNotebooks("falha")).toMatchObject([{ id: DEFAULT_NOTEBOOK_ID }]);
    expect(readNotebooks(JSON.stringify([{ id: "test", name: "Nome", questions: [null, { bank: "outro", questionId: "a" }] }])))
      .toMatchObject([{ id: DEFAULT_NOTEBOOK_ID }, { id: "test", questions: [] }]);
  });

  it("não informa sucesso se o navegador bloquear a gravação", () => {
    const deny = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("bloqueado"); });
    expect(() => updateNotebooks("a", items => items)).toThrow("Não foi possível salvar neste navegador.");
    deny.mockRestore();
  });
});
