// @vitest-environment node
// ZIP parsing uses binary buffers. jsdom lacks the browser Image.decode API.
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { splitFlashcardBack } from "../lib/flashcard-back";
import { makeZip, FLASHCARD_ZIP_TEMPLATE, parseFlashcardZip } from "../lib/flashcard-zip";
import { parseDeckJson } from "../lib/flashcard-json";

const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhXcAAAAASUVORK5CYII=";
const data = "data:image/png;base64," + png;
async function mockZip(
  manifest: unknown,
  files: Record<string, string> = { "imagens/card.png": png },
  folder = "",
) {
  const zip = new JSZip();
  zip.file(folder + "flashcards.json", JSON.stringify(manifest));
  for (const [path, bytes] of Object.entries(files))
    zip.file(folder + path, bytes, { base64: true });
  const bytes = await zip.generateAsync({ type: "arraybuffer" });
  return { name: "cartoes.zip", size: bytes.byteLength, arrayBuffer: async () => bytes };
}
describe("ZIP de flashcards de frente e verso", () => {
  it("associa imagem à frente e ao verso e aceita a face que só tem imagem", async () => {
    const file = await mockZip(
      {
        deck: "Dermato",
        cards: [
          { front: "", back: "Placa.", image: "imagens/card.png", image_side: "front" },
          { front: "O que é uma placa?", back: "", image: "imagens/card.png", image_side: "back" },
        ],
      },
      undefined,
      "baralho/",
    );
    const deck = await parseFlashcardZip(file);
    expect(deck.images).toEqual([]);
    expect(deck.cards.map(({ image, image_side }) => [image, image_side])).toEqual([
      [data, "front"],
      [data, "back"],
    ]);
  });
  it("importa o próprio modelo ZIP com resposta curta e complemento, preservando a imagem", async () => {
    const imported = await parseFlashcardZip(
      await mockZip(FLASHCARD_ZIP_TEMPLATE, { "imagens/circulo.png": png }),
    );
    const [example, imageOnly] = imported.cards;
    expect(splitFlashcardBack(example!.back)).toEqual({
      answer: "Um círculo.",
      complement: FLASHCARD_ZIP_TEMPLATE.cards[0]!.complemento,
    });
    expect(example).toMatchObject({ image: data, image_side: "front" });
    expect(imageOnly).toMatchObject({ back: "", image: data, image_side: "back" });
  });
  it("importa complemento multilinha e mantém os cartões sem complemento intactos", async () => {
    const complement = "Primeiro parágrafo.\n\nReferência: material de estudo.";
    const result = await parseFlashcardZip(
      await mockZip([
        {
          front: "Um",
          back: "Resposta curta",
          complemento: complement,
          image: "imagens/card.png",
          image_side: "back",
        },
        { front: "Dois", back: "Resposta longa sem rótulos\nSegunda linha." },
      ]),
    );
    expect(splitFlashcardBack(result.cards[0]!.back)).toEqual({
      answer: "Resposta curta",
      complement,
    });
    expect(result.cards[1]!.back).toBe("Resposta longa sem rótulos\nSegunda linha.");
  });
  it("rejeita complemento sem resposta curta mesmo quando o verso tem imagem", async () => {
    await expect(
      parseFlashcardZip(
        await mockZip([
          {
            front: "Um",
            back: "",
            complemento: "Detalhe",
            image: "imagens/card.png",
            image_side: "back",
          },
        ]),
      ),
    ).rejects.toThrow(/Cartão 1.*resposta curta/);
  });
  it("não descarta imagens diferentes com a mesma pergunta", async () => {
    const byteVariant = png.replace("x8AAw", "x8ABw");
    const file = await mockZip(
      {
        cards: [
          { front: "Qual lesão?", back: "Placa.", image: "imagens/card.png", image_side: "front" },
          { front: "Qual lesão?", back: "Placa.", image: "imagens/outra.png", image_side: "front" },
        ],
      },
      { "imagens/card.png": png, "imagens/outra.png": byteVariant },
    );
    expect((await parseFlashcardZip(file)).cards).toHaveLength(2);
  });
  it("rejeita imagem ausente, URL externa, extensão falsa e caminhos que saem do ZIP", async () => {
    for (const path of ["imagens/ausente.png", "https://example.org/card.png", "../card.png"]) {
      const file = await mockZip([
        { front: "Pergunta", back: "Resposta", image: path, image_side: "front" },
      ]);
      await expect(parseFlashcardZip(file)).rejects.toThrow(/Cartão 1/);
    }
    await expect(
      parseFlashcardZip(
        await mockZip(
          [{ front: "Pergunta", back: "Resposta", image: "imagens/falsa.png", image_side: "back" }],
          { "imagens/falsa.png": btoa("nao e png") },
        ),
      ),
    ).rejects.toThrow(/Formato/);
    await expect(
      parseFlashcardZip(
        await mockZip([{ front: "Frente", back: "Verso" }], { "../fora.png": png }),
      ),
    ).rejects.toThrow(/caminhos inválidos/);
  });
  it("bloqueia setas no ZIP e preserva o JSON com setas", async () => {
    const annotation = { tip: { x: 0.2, y: 0.2 }, label: { x: 0.7, y: 0.7 } };
    const source = {
      deck: "Setas",
      imageSource: data,
      cards: [{ front: "Frente", back: "Verso", annotation }],
    };
    expect(parseDeckJson(JSON.stringify(source)).images).toHaveLength(1);
    await expect(parseFlashcardZip(await mockZip(source))).rejects.toThrow(/sem setas/);
  });
});

it("mantém duas faces visuais e a ordem na ida e volta e remove apenas duplicatas", async () => {
  const other = data.replace("O+jh", "O+aJ");
  const card = {
    front: "",
    back: "",
    front_images: [data],
    back_images: [other, data],
    area: "A",
    topic: "B",
    tags: ["C"],
    difficulty: "hard",
  };
  const parsed = parseDeckJson(
    JSON.stringify({ cards: [card, card, { ...card, back_images: [data, other] }] }),
  );
  expect(parsed.duplicates).toBe(1);
  expect(parsed.cards).toHaveLength(2);
  const buffer = await makeZip("Faces", parsed.cards);
  expect(
    (
      await parseFlashcardZip({
        name: "faces.zip",
        size: buffer.byteLength,
        arrayBuffer: async () => buffer,
      })
    ).cards,
  ).toEqual(parsed.cards);
});
it("rejeita URLs, travessia e excesso nas listas", async () => {
  await expect(
    parseFlashcardZip({
      name: "a.zip",
      size: 21000000,
      arrayBuffer: async () => new ArrayBuffer(0),
    }),
  ).rejects.toThrow(/20 MB/);
  await expect(
    parseFlashcardZip({ name: "a.zip", size: 0, arrayBuffer: async () => new ArrayBuffer(0) }),
  ).rejects.toThrow(/abrir o ZIP/);
  for (const path of ["https://example.invalid/a.png", "../a.png", "ausente.png", data])
    await expect(
      parseFlashcardZip(await mockZip([{ front: "A", back_images: [path] }])),
    ).rejects.toThrow(/Cartão 1/);
  expect(() =>
    parseDeckJson(JSON.stringify([{ front: "A", back_images: Array(13).fill(data) }])),
  ).toThrow(/12/);
  expect(() =>
    parseDeckJson(JSON.stringify([{ front: "A", back_images: [data.replace("png", "jpeg")] }])),
  ).toThrow(/imagem inválida/);
});
