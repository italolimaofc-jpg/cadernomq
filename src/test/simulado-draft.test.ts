import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSimulado, filterSimuladoQuestions } from "@/lib/simulado";
import {
  readSimuladoDrafts,
  removeSimuladoDraft,
  saveSimuladoDraft,
  simuladoAnsweredCount,
  SIMULADO_TTL_MS,
  type SimuladoDraft,
} from "@/lib/simulado-draft";
import type { Question } from "@/lib/store";

const question: Question = {
  id: "q-1",
  source: "Prova",
  area: "Pediatria",
  subject: "Asma",
  statement: "Questão de teste",
  options: [
    { letter: "A", text: "Alternativa" },
    { letter: "B", text: "Outra" },
  ],
  answer: "A",
  explanation: null,
  images: [],
  banca: "São Paulo",
  ano: 2024,
};
const exam = [question, { ...question, id: "q-2", banca: "UFPE", ano: 2025 }];
const sample: SimuladoDraft = {
  version: 1,
  id: "b30ab83d-6de6-4e89-b9e4-0031a89afac4",
  source: "publico",
  updatedAt: 10,
  exam,
  attempts: { "q-1": { selected: "A", correct: true, at: 9, response: "Texto salvo" } },
  settings: {
    areas: [],
    subjects: ["Asma"],
    institutions: [],
    years: [],
    tags: [],
    unanswered: true,
  },
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(100);
});
afterEach(() => vi.useRealTimers());

describe("rascunhos de simulado", () => {
  it("mantém ordem, respostas, banco e filtros separados por conta", () => {
    saveSimuladoDraft(localStorage, "conta-a", sample);
    expect(readSimuladoDrafts(localStorage, "conta-b")).toEqual([]);
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([sample]);
  });

  it("mantém dois simulados, remove só o solicitado e limpa quando termina", () => {
    const other = {
      ...sample,
      id: "7be0e905-66be-4cc2-a7eb-6456be9ca888",
      source: "privado" as const,
      updatedAt: 20,
    };
    saveSimuladoDraft(localStorage, "conta-a", sample);
    saveSimuladoDraft(localStorage, "conta-a", other);
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([other, sample]);
    removeSimuladoDraft(localStorage, "conta-a", other.id);
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([sample]);
    saveSimuladoDraft(localStorage, "conta-a", {
      ...sample,
      attempts: { ...sample.attempts, "q-2": { selected: "B", correct: false, at: 11 } },
    });
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([]);
  });

  it("vence com 24 horas completas, limpa só a conta lida e renova a partir da última atividade", () => {
    saveSimuladoDraft(localStorage, "conta-a", sample);
    saveSimuladoDraft(localStorage, "conta-b", sample);
    vi.setSystemTime(sample.updatedAt + SIMULADO_TTL_MS - 1);
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([sample]);
    expect(localStorage.length).toBe(2);

    const renewed = { ...sample, updatedAt: Date.now() };
    saveSimuladoDraft(localStorage, "conta-a", renewed);
    vi.setSystemTime(sample.updatedAt + SIMULADO_TTL_MS);
    expect(readSimuladoDrafts(localStorage, "conta-b")).toEqual([]);
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([renewed]);
    expect(localStorage.length).toBe(1);

    vi.setSystemTime(renewed.updatedAt + SIMULADO_TTL_MS);
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([]);
    expect(localStorage.length).toBe(0);
  });

  it("ignora simulado danificado e respostas que não pertencem à prova", () => {
    saveSimuladoDraft(localStorage, "conta-a", {
      ...sample,
      attempts: { ...sample.attempts, outro: { selected: "A", correct: true, at: 9 } },
    });
    localStorage.setItem("caderno:simulado:v1:conta-a:dado-inválido", "{");
    expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([sample]);
  });
});

describe("filtros de simulado do Meu Banco", () => {
  it("combina instituição, ano e assunto e não inventa dados ausentes", () => {
    const questions = [...exam, { ...question, id: "sem-data", banca: null, ano: null }];
    expect(
      filterSimuladoQuestions(questions, ["Pediatria"], ["asma"], ["sao paulo"], ["2024"]),
    ).toEqual([question]);
    expect(filterSimuladoQuestions(questions, [], [], ["São Paulo"], ["2025"])).toEqual([]);
    expect(buildSimulado(questions, [], [], 10, () => 0, ["UFPE"], ["2025"])).toEqual([exam[1]]);
    expect(filterSimuladoQuestions(questions, [], [])).toEqual(questions);
  });
});

it("preserva resposta discursiva não avaliada na própria conta até a correção", () => {
  const discursive = {
    ...question,
    id: "discursiva",
    options: [],
    answer: null,
    explanation: "Modelo",
  };
  const draft: SimuladoDraft = {
    ...sample,
    exam: [question, discursive],
    pendingDiscursive: { discursiva: { response: "Resposta do estudante", ms: 1400 } },
  };
  saveSimuladoDraft(localStorage, "conta-a", draft);
  const restored = readSimuladoDrafts(localStorage, "conta-a")[0]!;
  expect(simuladoAnsweredCount(restored)).toBe(2);
  expect(restored.pendingDiscursive).toEqual(draft.pendingDiscursive);
  expect(restored.attempts["discursiva"]).toBeUndefined();
  expect(readSimuladoDrafts(localStorage, "conta-b")).toEqual([]);
  saveSimuladoDraft(localStorage, "conta-a", {
    ...restored,
    pendingDiscursive: {},
    attempts: {
      ...restored.attempts,
      discursiva: {
        selected: "acertou",
        correct: true,
        at: 100,
        response: "Resposta do estudante",
      },
    },
  });
  expect(readSimuladoDrafts(localStorage, "conta-a")).toEqual([]);
});
