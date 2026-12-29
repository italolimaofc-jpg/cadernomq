import { describe, expect, it } from "vitest";
import { buildDeckJson, parseDeckJson } from "@/lib/flashcard-json";
import { imageArrowStart, imageMaskOnly } from "@/lib/flashcard-image";

describe("parseDeckJson", () => {
  it("lê o formato { deck, cards } com campos em inglês", () => {
    const p = parseDeckJson(
      JSON.stringify({
        deck: "Fisiologia Cardiovascular",
        cards: [
          {
            front: "Função do nó sinoatrial?",
            back: "Marca-passo fisiológico.",
            subject: "Fisiologia",
            topic: "Sistema cardiovascular",
            difficulty: "medium",
            tags: ["cardiologia"],
          },
        ],
      }),
    );
    expect(p.deck).toBe("Fisiologia Cardiovascular");
    expect(p.cards).toHaveLength(1);
    expect(p.cards[0]).toMatchObject({
      front: "Função do nó sinoatrial?",
      area: "Fisiologia",
      subject: "Sistema cardiovascular",
      difficulty: "Média",
      tags: ["cardiologia"],
    });
  });

  it("aceita lista simples e campos em português", () => {
    const p = parseDeckJson(
      JSON.stringify([{ frente: "P?", verso: "R.", disciplina: "Anatomia", assunto: "Coração" }]),
    );
    expect(p.cards[0]).toMatchObject({
      front: "P?",
      back: "R.",
      area: "Anatomia",
      subject: "Coração",
    });
  });

  it("preserva perguntas iguais com respostas diferentes", () => {
    const p = parseDeckJson(
      JSON.stringify({
        cards: [
          { front: "Mesma pergunta", back: "A" },
          { front: "mesma  pergunta", back: "B" },
        ],
      }),
    );
    expect(p.cards).toHaveLength(2);
    expect(p.duplicates).toBe(0);
  });

  it("rejeita cartão sem frente ou verso", () => {
    expect(() => parseDeckJson(JSON.stringify({ cards: [{ front: "Só frente" }] }))).toThrow(
      /frente e verso/,
    );
  });

  it("rejeita JSON inválido ou vazio", () => {
    expect(() => parseDeckJson("não é json")).toThrow(/inválido/);
    expect(() => parseDeckJson('{"cards":[]}')).toThrow(/Nenhum cartão/);
  });

  it("reimporta uma só imagem e conserva as setas mesmo com frentes iguais", () => {
    const source =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1kAAAAASUVORK5CYII=";
    const annotation = {
      tip: { x: 0.5, y: 0.3 },
      label: { x: 0.15, y: 0.2 },
      mask: { x: 0.1, y: 0.2, width: 0.2, height: 0.1 },
      color: "#62cfd3",
    };
    const cards = [
      {
        front: "Nome?",
        back: "Uma resposta",
        area: "Anatomia",
        subject: "Encéfalo",
        tags: [],
        difficulty: null,
        annotation,
        next_due: "2026-12-13",
        reps: 1,
      },
      {
        front: "Nome?",
        back: "Outra resposta",
        area: "Anatomia",
        subject: "Encéfalo",
        tags: [],
        difficulty: null,
        annotation: { ...annotation, label: { x: 0.9, y: 0.8 } },
      },
    ];
    const raw = JSON.stringify(buildDeckJson("Encéfalo", cards, source));
    expect(raw.split(source)).toHaveLength(2);
    expect(raw).not.toMatch(/next_due|reps/);
    const result = parseDeckJson(raw);
    expect(result.images[0]?.source).toBe(source);
    expect(result.duplicates).toBe(0);
    expect(result.images[0]?.cards.map(({ back, annotation }) => ({ back, annotation }))).toEqual(
      cards.map(({ back, annotation }) => ({ back, annotation })),
    );
    expect(() => parseDeckJson(raw.replace(source, "https://example.invalid/imagem.png"))).toThrow(
      /imagem do baralho/,
    );
    expect(() => parseDeckJson(raw.replace("#62cfd3", "url(#qualquer)"))).toThrow(/coordenadas/);
  });
});

it("faz a seta sair da borda da máscara mais voltada para o alvo", () => {
  const label = { x: 0.875, y: 0.875 };
  const mask = { x: 0.25, y: 0.25, width: 0.25, height: 0.125 };
  expect(imageArrowStart({ tip: { x: 0.875, y: 0.375 }, label, mask })).toEqual({
    x: 0.5,
    y: 0.3125,
  });
  expect(imageArrowStart({ tip: { x: 0.375, y: 0.125 }, label, mask })).toEqual({
    x: 0.375,
    y: 0.25,
  });
  expect(imageArrowStart({ tip: { x: 0.125, y: 0.3125 }, label, mask })).toEqual({
    x: 0.25,
    y: 0.3125,
  });
  expect(imageArrowStart({ tip: { x: 0.375, y: 0.875 }, label, mask })).toEqual({
    x: 0.375,
    y: 0.375,
  });
  expect(imageArrowStart({ tip: { x: 0.125, y: 0.125 }, label })).toEqual(label);
});

it("exporta e reimporta um baralho que contém apenas máscaras", () => {
  const source =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1kAAAAASUVORK5CYII=";
  const annotation = imageMaskOnly({ x: 0.2, y: 0.3, width: 0.25, height: 0.15 });
  const card = {
    front: "Máscara 1",
    back: "Tálamo",
    area: "Anatomia",
    subject: "Encéfalo",
    tags: [],
    difficulty: null,
    annotation,
  };
  const payload = buildDeckJson("Encéfalo", [card], source);
  expect(parseDeckJson(JSON.stringify(payload)).images[0]?.cards).toEqual([card]);
  expect(() =>
    parseDeckJson(
      JSON.stringify({
        ...payload,
        cards: [{ ...payload.cards[0], annotation: { ...annotation, mask: undefined } }],
      }),
    ),
  ).toThrow(/coordenadas/);
});
