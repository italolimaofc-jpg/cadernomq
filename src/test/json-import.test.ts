import { describe, expect, it } from "vitest";
import { parseQuestionsJson, parseQuestionsMeta } from "@/lib/json-import";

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

describe("tags no JSON do Banco Público", () => {
  const parse = (questions: unknown[]) => parseQuestionsJson(JSON.stringify({ questions }), { publicTags: true });
  const fechada = { enunciado: "Qual o diagnóstico?", alternativas: ["A", "B"], resposta: "A" };

  it("leva tags normalizadas para todos os tipos e aceita o alias etiquetas", () => {
    expect(parse([
      { ...fechada, tags: ["  Crise   asmática ", "crise asmatica", "Controle"] },
      { tipo: "certo_errado", enunciado: "Afirmação clínica", resposta: "C", etiquetas: ["Semiologia"] },
      { tipo: "vf", enunciado: "Julgue", afirmacoes: ["a", "b", "c", "d"], resposta: "VFVF", tags: ["Tratamento"] },
      { tipo: "discursiva", enunciado: "Explique", resposta_modelo: "Modelo", tags: ["Diagnóstico diferencial"] },
      fechada,
    ]).map(q => q.tags)).toEqual([
      ["Crise asmática", "Controle"], ["Semiologia"], ["Tratamento"], ["Diagnóstico diferencial"], [],
    ]);
  });

  it("rejeita lista malformada com o número da questão", () => {
    for (const tags of ["Asma", null, [12], [null]]) {
      expect(() => parse([fechada, { ...fechada, tags }])).toThrow(/Questão 2:.*lista de textos/);
    }
  });

  it("valida tamanho após normalização e contagem após deduplicação", () => {
    const dez = Array.from({ length: 10 }, (_, index) => `Tema ${index}`);
    expect(parse([{ ...fechada, tags: [...dez, "tema 0"] }])[0]!.tags).toEqual(dez);
    expect(() => parse([{ ...fechada, tags: [...dez, "Outra"] }])).toThrow(/até 10 tags/);
    expect(() => parse([{ ...fechada, tags: ["   "] }])).toThrow(/1 a 40 caracteres/);
    expect(() => parse([{ ...fechada, tags: ["x".repeat(41)] }])).toThrow(/1 a 40 caracteres/);
    expect(parse([{ ...fechada, tags: ["  " + "é".repeat(40) + "   "] }])[0]!.tags).toEqual(["é".repeat(40)]);
  });
});

describe("PostgreSQL-compatible JSON imports", () => {
  it("removes decoded NUL characters from question text, nested options, tags and metadata", () => {
    const raw = JSON.stringify({ questions: [{
      enunciado: "Crian\u0000ça com febre?",
      alternativas: ["Rubé\u0000ola", { letra: "B\u0000", texto: "Sarampo" }],
      resposta: "\u0000A",
      explicacao: "Comen\u0000tário",
      area: "Pedia\u0000tria",
      assunto: "Exan\u0000temas",
      tags: ["Ru\u0000béola"],
      instituicao: "UF\u0000PE",
      ano: "20\u000025",
    }] });

    const questions = parseQuestionsJson(raw, { publicTags: true });
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      statement: "Criança com febre?",
      options: [{ letter: "A", text: "Rubéola" }, { letter: "B", text: "Sarampo" }],
      answer: "A",
      explanation: "Comentário",
      area: "Pediatria",
      subject: "Exantemas",
      tags: ["Rubéola"],
    });
    expect(parseQuestionsMeta(raw)).toEqual([{ instituicao: "UFPE", ano: 2025 }]);
  });

  it("preserves literal backslash-u text and optional null values", () => {
    const raw = JSON.stringify([{
      enunciado: "Texto literal \\u0000 permanece.",
      alternativas: ["A", "B"],
      resposta: "B",
      explicacao: null,
      instituicao: null,
      ano: null,
    }]);
    expect(parseQuestionsJson(raw, { publicTags: true })[0]).toMatchObject({
      statement: "Texto literal \\u0000 permanece.",
      explanation: null,
      tags: [],
    });
    expect(parseQuestionsMeta(raw)).toEqual([{ instituicao: null, ano: null }]);
  });

  it("still rejects a required field that is empty after cleanup", () => {
    const raw = JSON.stringify([{ enunciado: "\u0000", alternativas: ["A", "B"], resposta: "A" }]);
    expect(() => parseQuestionsJson(raw, { publicTags: true })).toThrow(/Questão 1.*enunciado/);
  });
});

describe("discursive JSON images", () => {
  const model = "**Resposta-modelo**\n\n**Comentario explicativo**";
  const png = "data:image/png;base64,AA";
  const jpeg = "data:image/jpeg;base64,BB";
  const https = "https://example.com/figure.jpg";
  it("preserves multiple images and model answer for discursive public imports without options", () => {
    const [q] = parseQuestionsJson(JSON.stringify([{
      tipo: "discursiva", enunciado: "Interprete os exames", resposta_modelo: model,
      imagens: [png, "  " + jpeg + "  ", https, "ftp://unsupported", null, ""],
      tags: ["Exames"]
    }]), { publicTags: true });
    expect(q).toMatchObject({ statement: "Interprete os exames", options: [], answer: null,
      explanation: model, images: [png, jpeg, https], tags: ["Exames"] });
  });
  it.each([
    { images: [png, jpeg] }, { image: png }, { imagem: png }, { imagens: png },
  ])("supports the same image aliases for both kinds of imports: %o", (fields) => {
    const [disc, closed] = parseQuestionsJson(JSON.stringify([
      { type: "essay", statement: "Explain", model_answer: model, ...fields },
      { statement: "Choose", options: ["a", "b"], answer: "A", ...fields },
    ]));
    expect(disc!.images).toEqual(closed!.images);
    expect(disc!.images?.length ?? 0).toBeGreaterThan(0);
  });
  it("keeps empty images for discursive questions without images", () => {
    const [q] = parseQuestionsJson(JSON.stringify([{ tipo: "discursiva", enunciado: "Explique", resposta_modelo: model }]));
    expect(q!.images).toEqual([]);
  });
});