import { describe, expect, it } from "vitest";
import { readFlashcardPages } from "../lib/flashcard-collection-load";

const rows = Array.from({ length: 72 }, (_, i) => ({ id: String(i) }));
describe("leitura dos cartões", () => {
  it("busca todas as páginas sem truncar os cartões mais novos", async () => {
    const found = await readFlashcardPages((offset, size) => Promise.resolve({
      data: rows.slice(offset, offset + size), error: null, status: 200,
    }));
    expect(found).toEqual(rows);
  });
  it("repete do mesmo ponto com lotes menores em caso de timeout ou limite de tamanho", async () => {
    const ranges: Array<[number, number]> = [];
    const found = await readFlashcardPages((offset, size) => {
      ranges.push([offset, size]);
      return Promise.resolve(size === 50 && offset >= 50
        ? { data: null, error: { code: "57014" }, status: 500 }
        : size === 10 ? { data: null, error: {}, status: 413 }
        : { data: rows.slice(offset, offset + size), error: null, status: 200 });
    });
    expect(found).toEqual(rows);
    expect(ranges.slice(0, 4)).toEqual([[0, 50], [50, 50], [50, 10], [50, 1]]);
  });
  it("não tenta contornar uma falha de permissão", async () => {
    const sizes: number[] = [];
    await expect(readFlashcardPages((_, size) => {
      sizes.push(size);
      return Promise.resolve({ data: null, error: { code: "42501" }, status: 403 });
    })).rejects.toThrow("Não foi possível carregar os cartões");
    expect(sizes).toEqual([50]);
  });
});
