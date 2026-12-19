import { describe, expect, it } from "vitest";
import { publicStudyQuestionFilters, sameQuestionTopic } from "@/lib/study-question-filters";

const entry = (parent: string, value: string) => ({ kind: "subject", parent, value });
const catalog = [
  entry("Pediatria", "Crises febris e síndromes epilépticas"),
  entry("Pediatria", "Convulsão Febril"),
  entry("Pediatria", "Febre reumática"),
  entry("Pediatria", "Glomerulonefrite pós-estreptocócica"),
  entry("Pediatria", "Glomerulopatias (Síndrome nefrótica e nefrítica)"),
  entry("Pediatria", "Infecção do trato urinário (ITU)"),
  entry("Cardiologia", "Febre reumática"),
];

describe("vínculo de assuntos no banco", () => {
  it.each([
    ["Crises febris e Síndromes epilépticas", "Crises febris e síndromes epilépticas"],
    ["Doença Reumática", "Febre reumática"],
    ["Glomerulonefrite pós-estreptocóccica (GNPE)", "Glomerulonefrite pós-estreptocócica"],
    ["Infecções do trato urinário (ITU)", "Infecção do trato urinário (ITU)"],
  ])("resolve %s sem alterar o cadastro", (subject, expected) => {
    expect(publicStudyQuestionFilters({ area: "Pediatria", subject }, catalog)).toEqual({
      area: ["Pediatria"],
      subject: [expected],
    });
  });

  it("não junta bancos, áreas nem assuntos próximos", () => {
    const topic = { area: "Pediatria", subject: "Crises febris e Síndromes epilépticas" };
    expect(sameQuestionTopic(topic, { area: "Pediatria", subject: "Convulsão Febril" })).toBe(
      false,
    );
    expect(
      sameQuestionTopic(
        { area: "Pediatria", subject: "Doença Reumática" },
        { area: "Cardiologia", subject: "Febre reumática" },
      ),
    ).toBe(false);
  });

  it("mantém filtros exatos e não abre todo o banco se não houver assunto correspondente", () => {
    expect(publicStudyQuestionFilters({ area: "Pediatria", subject: "Vacinas" }, catalog)).toEqual({
      area: ["Pediatria"],
      subject: ["Vacinas"],
    });
  });
});
