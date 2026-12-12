import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { parseFlashcardZip } from "../lib/flashcard-zip";
import { parseDeckJson } from "../lib/flashcard-json";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhXcAAAAASUVORK5CYII=";
const data = "data:image/png;base64," + png;
async function mockZip(manifest: unknown, files = { "imagens/card.png": png }, folder = "") {
  const zip = new JSZip();
  zip.file(folder + "flashcards.json", JSON.stringify(manifest));
  for (const [path, bytes] of Object.entries(files)) zip.file(folder + path, bytes, { base64: true });
  const bytes = await zip.generateAsync({ type: "arraybuffer" });
  return { name: "cartoes.zip", size: bytes.byteLength, arrayBuffer: async () => bytes };
}
describe("ZIP de flashcards de frente e verso", () => {
  it("associa imagem à frente e ao verso e aceita a face que só tem imagem", async () => {
    const file = await mockZip({ deck: "Dermato", cards: [
      { front: "", back: "Placa.", image: "imagens/card.png", image_side: "front" },
      { front: "O que é uma placa?", back: "", image: "imagens/card.png", image_side: "back" },
    ] }, undefined, "baralho/");
    const deck = await parseFlashcardZip(file);
    expect(deck.images).toEqual([]);
    expect(deck.cards.map(({image, image_side}) => [image, image_side])).toEqual([[data, "front"], [data, "back"]]);
  });
  it("não descarta imagens diferentes com a mesma pergunta", async () => {
    const byteVariant = png.replace("x8AAw", "x8ABw");
    const file = await mockZip({ cards: [
      { front: "Qual lesão?", back: "Placa.", image: "imagens/card.png", image_side: "front" },
      { front: "Qual lesão?", back: "Placa.", image: "imagens/outra.png", image_side: "front" },
    ] }, { "imagens/card.png": png, "imagens/outra.png": byteVariant });
    expect((await parseFlashcardZip(file)).cards).toHaveLength(2);
  });
  it("rejeita imagem ausente, URL externa, extensão falsa e caminhos que saem do ZIP", async () => {
    for (const path of ["imagens/ausente.png", "https://example.org/card.png", "../card.png"]) {
      const file = await mockZip([{ front: "Pergunta", back: "Resposta", image: path, image_side: "front" }]);
      await expect(parseFlashcardZip(file)).rejects.toThrow(/Cartão 1/);
    }
    await expect(parseFlashcardZip(await mockZip([{ front: "Pergunta", back: "Resposta", image: "imagens/falsa.png", image_side: "back" }], { "imagens/falsa.png": btoa("nao e png") }))).rejects.toThrow(/Formato/);
    await expect(parseFlashcardZip(await mockZip([{ front: "Frente", back: "Verso" }], { "../fora.png": png }))).rejects.toThrow(/caminhos inválidos/);
  });
  it("bloqueia setas no ZIP e preserva o JSON com setas", async () => {
    const annotation = { tip: { x: .2, y: .2 }, label: { x: .7, y: .7 } };
    const source = { deck: "Setas", imageSource: data, cards: [{ front: "Frente", back: "Verso", annotation }] };
    expect(parseDeckJson(JSON.stringify(source)).images).toHaveLength(1);
    await expect(parseFlashcardZip(await mockZip(source))).rejects.toThrow(/sem setas/);
  });
});
