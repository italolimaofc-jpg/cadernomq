import { describe, expect, it } from "vitest";
import {
  countDeckCards,
  groupStudyMaterials,
  parseStudySearch,
  studySlug,
} from "@/lib/study-navigation";

describe("navegação da Área de Estudo", () => {
  it("mantém nomes parecidos e assuntos homônimos separados", () => {
    const material = groupStudyMaterials(
      [
        { area: "Pediatria", subject: "Vacinas" },
        { area: "Pediatria", subject: "Vacinas" },
      ],
      [
        { area: "Neonatologia", subject: "Vacinas", cardCount: 2 },
        { area: "Pediatria", subject: "Asma", cardCount: 5 },
      ],
    );
    expect(material).toEqual([
      {
        name: "Neonatologia",
        summaries: 0,
        flashcards: 2,
        subjects: [{ name: "Vacinas", summaries: 0, flashcards: 2 }],
      },
      {
        name: "Pediatria",
        summaries: 2,
        flashcards: 5,
        subjects: [
          { name: "Asma", summaries: 0, flashcards: 5 },
          { name: "Vacinas", summaries: 2, flashcards: 0 },
        ],
      },
    ]);
  });

  it("não cria temas inexistentes nem perde a contagem da área se faltar assunto", () => {
    expect(groupStudyMaterials([], [])).toEqual([]);
    expect(groupStudyMaterials([{ area: "Pediatria", subject: "" }], [])).toEqual([
      { name: "Pediatria", summaries: 1, flashcards: 0, subjects: [] },
    ]);
  });

  it("conta cartões pelo baralho e não inclui áreas com apenas baralhos vazios", () => {
    expect([...countDeckCards([{ deck_id: "1" }, { deck_id: "1" }, { deck_id: "2" }])]).toEqual([
      ["1", 2],
      ["2", 1],
    ]);
    expect(
      groupStudyMaterials([], [{ area: "Pediatria", subject: "Vacinas", cardCount: 0 }]),
    ).toEqual([]);
  });

  it("mantém a URL estável, sem barras nem colisões de acentos e pontuação", () => {
    const labels = [
      "Cirurgia Abdominal",
      "Cirurgia/Abdominal",
      "Cirurgia-Abdominal",
      "Hematologia",
      "Hematología",
      "💉",
    ];
    const slugs = labels.map(studySlug);
    expect(new Set(slugs).size).toBe(labels.length);
    for (const [i, slug] of slugs.entries()) {
      expect(slug).toMatch(/^[a-z0-9.-]+~[a-z0-9.]+$/);
      expect(studySlug(labels[i]!)).toBe(slug);
    }
  });

  it("aceita abas existentes em links antigos e ignora valores inválidos", () => {
    expect(parseStudySearch({ area: "Pediatria", subject: "Vacinas", tab: "questoes" })).toEqual({
      area: "Pediatria",
      subject: "Vacinas",
      tab: "questoes",
      bank: undefined,
    });
    expect(parseStudySearch({ area: ["Pediatria"], tab: "editar" })).toEqual({
      area: undefined,
      subject: undefined,
      tab: undefined,
      bank: undefined,
    });
  });
});
