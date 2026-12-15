import { describe, expect, it } from "vitest";
import { editQuestionHighlights, questionMarksFor } from "./question-highlight-ranges";
import { highlightPalette, questionHighlightPalette } from "./text-highlights";

describe("paleta de grifos das questões", () => {
  const field = { field: "stem", text: "primeiro segundo", offset: 0 };

  it("oferece amarelo, vermelho, azul e verde sem mudar a paleta de resumos", () => {
    expect(questionHighlightPalette.map(({ color }) => color)).toEqual([
      "yellow", "red", "blue", "green",
    ]);
    expect(highlightPalette.map(({ color }) => color)).toEqual([
      "yellow", "green", "pink", "blue",
    ]);
  });

  it("salva e relê vermelho sem mudar os grifos rosa antigos", () => {
    const saved = editQuestionHighlights(
      ["stem:0:8:pink"],
      [field],
      [{ field: "stem", start: 9, end: 16 }],
      "red",
    );
    expect(saved).toEqual(["stem:0:8:pink", "stem:9:16:red"]);
    expect(questionMarksFor(saved, field, false)).toEqual([
      { start: 0, end: 8, color: "pink" },
      { start: 9, end: 16, color: "red" },
    ]);
  });

  it("continua lendo os grifos sem cor registrada", () => {
    expect(questionMarksFor(["stem:0:8"], field, false)).toEqual([
      { start: 0, end: 8, color: "yellow" },
    ]);
  });
});
