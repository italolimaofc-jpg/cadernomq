import { describe, expect, it } from "vitest";
import { joinFlashcardBack, splitFlashcardBack } from "../lib/flashcard-back";
import { parseDeckData } from "../lib/flashcard-json";

describe("complemento dos flashcards", () => {
  it("separa a resposta quando o verso já tem explicação e referência explícitas", () => {
    const complement = "Informação completa: informação de exemplo.\n\nComplemento: detalhe.\n\nReferência original: exemplo.";
    expect(splitFlashcardBack("Th2\n\n" + complement)).toEqual({ answer: "Th2", complement });
  });
  it("preserva respostas multilinha sem seções explícitas", () => {
    const answer = "Linha 1\nLinha 2\nComplemento alimentar não é um rótulo.";
    expect(splitFlashcardBack(answer)).toEqual({ answer, complement: "" });
    expect(splitFlashcardBack("Complemento: isso é a resposta.")).toEqual({ answer: "Complemento: isso é a resposta.", complement: "" });
  });
  it("aceita os rótulos antigos com negrito e quebras CRLF", () => {
    expect(splitFlashcardBack("Curta\r\n\r\n**Complemento:** detalhe")).toEqual({ answer: "Curta", complement: "detalhe" });
    expect(splitFlashcardBack("Curta\n**Complemento**: detalhe")).toEqual({ answer: "Curta", complement: "detalhe" });
  });
  it("preserva o texto do complemento ao salvar no formato já compatível com o banco", () => {
    for (const complement of ["Explicação\nEm duas linhas", "Informação completa: detalhe\nReferência original: fonte"]) {
      expect(splitFlashcardBack(joinFlashcardBack("Resposta", complement))).toEqual({ answer: "Resposta", complement });
    }
  });
  it("aceita campo complemento em JSON, sem descartar as seções antigas", () => {
    const [card] = parseDeckData([{ front: "Frente", back: "Curta\nComplemento: Antigo", complemento: "Novo" }]).cards;
    expect(splitFlashcardBack(card!.back)).toEqual({ answer: "Curta", complement: "Antigo\n\nNovo" });
  });
  it("mantém a regra de exigir resposta quando o complemento é fornecido", () => {
    expect(() => parseDeckData([{ front: "Frente", complemento: "Sem resposta" }])).toThrow("resposta curta");
  });
});
