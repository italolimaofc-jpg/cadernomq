import { describe, expect, it } from "vitest";
import { parseDeckJson } from "@/lib/flashcard-json";

describe("parseDeckJson", () => {
  it("lê o formato { deck, cards } com campos em inglês", () => {
    const p = parseDeckJson(JSON.stringify({
      deck: "Fisiologia Cardiovascular",
      cards: [{ front: "Função do nó sinoatrial?", back: "Marca-passo fisiológico.", subject: "Fisiologia", topic: "Sistema cardiovascular", difficulty: "medium", tags: ["cardiologia"] }],
    }));
    expect(p.deck).toBe("Fisiologia Cardiovascular");
    expect(p.cards).toHaveLength(1);
    expect(p.cards[0]).toMatchObject({ front: "Função do nó sinoatrial?", area: "Fisiologia", subject: "Sistema cardiovascular", difficulty: "Média", tags: ["cardiologia"] });
  });

  it("aceita lista simples e campos em português", () => {
    const p = parseDeckJson(JSON.stringify([{ frente: "P?", verso: "R.", disciplina: "Anatomia", assunto: "Coração" }]));
    expect(p.cards[0]).toMatchObject({ front: "P?", back: "R.", area: "Anatomia", subject: "Coração" });
  });

  it("ignora cartões duplicados pela frente", () => {
    const p = parseDeckJson(JSON.stringify({ cards: [{ front: "Mesma pergunta", back: "A" }, { front: "mesma  pergunta", back: "B" }] }));
    expect(p.cards).toHaveLength(1);
    expect(p.duplicates).toBe(1);
  });

  it("rejeita cartão sem frente ou verso", () => {
    expect(() => parseDeckJson(JSON.stringify({ cards: [{ front: "Só frente" }] }))).toThrow(/frente e verso/);
  });

  it("rejeita JSON inválido ou vazio", () => {
    expect(() => parseDeckJson("não é json")).toThrow(/inválido/);
    expect(() => parseDeckJson('{"cards":[]}')).toThrow(/Nenhum cartão/);
  });
});
