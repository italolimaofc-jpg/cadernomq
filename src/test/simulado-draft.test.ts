import { beforeEach, describe, expect, it } from "vitest";
import { buildSimulado, filterSimuladoQuestions } from "@/lib/simulado";
import { readSimuladoDrafts, removeSimuladoDraft, saveSimuladoDraft, type SimuladoDraft } from "@/lib/simulado-draft";
import type { Question } from "@/lib/store";

const question: Question = {
  id: "q-1", source: "Prova", area: "Pediatria", subject: "Asma",
  statement: "Questão de teste", options: [{ letter: "A", text: "Alternativa" }, { letter: "B", text: "Outra" }],
  answer: "A", explanation: null, images: [], banca: "São Paulo", ano: 2024,
};
const exam = [question, { ...question, id: "q-2", banca: "UFPE", ano: 2025 }];
const sample: SimuladoDraft = {
  version: 1, id: "b30ab83d-6de6-4e89-b9e4-0031a89afac4", source: "publico",
  updatedAt: 10, exam,
  attempts: { "q-1": { selected: "A", correct: true, at: 9, response: "Texto salvo" } },
  settings: { areas: [], subjects: ["Asma"], institutions: [], years: [], tags: [], unanswered: true },
};

beforeEach(() => localStorage.clear());

describe("rascunhos de simulado", () => {
  it("mantém ordem, respostas, banco e filtros separados por conta", () => {
    saveSimuladoDraft(localStorage, "conta-a", sample);
    expect(readSimuladoDrafts(localStorage, "conta-b")).toEqual([]);
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([sample]);
  });

  it("mantém dois simulados, remove só o solicitado e limpa quando termina", () => {
    const other = { ...sample, id: "7be0e905-66be-4cc2-a7eb-6456be9ca888", source: "privado" as const, updatedAt: 20 };
    saveSimuladoDraft(localStorage, "conta-a", sample);
    saveSimuladoDraft(localStorage, "conta-a", other);
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([other, sample]);
    removeSimuladoDraft(localStorage, "conta-a", other.id);
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([sample]);
    saveSimuladoDraft(localStorage, "conta-a", {
      ...sample, attempts: { ...sample.attempts, "q-2": { selected: "B", correct: false, at: 11 } },
    });
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([]);
  });

  it("ignora simulado danificado e respostas que não pertencem à prova", () => {
    saveSimuladoDraft(localStorage, "conta-a", {
      ...sample, attempts: { ...sample.attempts, outro: { selected: "A", correct: true, at: 9 } },
    });
    localStorage.setItem("caderno:simulado:v1:conta-a:dado-inválido", "{");
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([sample]);
  });
});

describe("filtros de simulado do Meu Banco", () => {
  it("combina instituição, ano e assunto e não inventa dados ausentes", () => {
    const questions = [...exam, { ...question, id: "sem-data", banca: null, ano: null }];
    expect(filterSimuladoQuestions(questions, ["Pediatria"], ["asma"], ["sao paulo"], ["2024"])).toEqual([question]);
    expect(filterSimuladoQuestions(questions, [], [], ["São Paulo"], ["2025"])).toEqual([]);
    expect(buildSimulado(questions, [], [], 10, () => 0, ["UFPE"], ["2025"])).toEqual([exam[1]]);
    expect(filterSimuladoQuestions(questions, [], [])).toEqual(questions);
  });
});
