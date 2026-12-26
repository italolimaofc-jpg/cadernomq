import { describe, expect, it } from "vitest";
import { readFlashcardPages } from "./flashcard-collection-load";

describe("flashcard collection paging without photos", () => {
  it("reads 2,034 light rows in five requests without gaps", async () => {
    const cards = Array.from({ length: 2034 }, (_, i) => ({ id: String(i) }));
    const requests: number[] = [];
    const result = await readFlashcardPages((offset, size) => {
      requests.push(offset);
      return Promise.resolve({ data: cards.slice(offset, offset + size), error: null, status: 200 });
    }, 500);
    expect(requests).toEqual([0, 500, 1000, 1500, 2000]);
    expect(result).toEqual(cards);
  });

  it("keeps the offset when a photo request needs smaller pages", async () => {
    const cards = Array.from({ length: 12 }, (_, i) => ({ id: String(i) }));
    const requests: [number, number][] = [];
    const result = await readFlashcardPages((offset, size) => {
      requests.push([offset, size]);
      return Promise.resolve(offset === 10 && size === 10
        ? { data: null, error: { code: "57014" }, status: 500 }
        : { data: cards.slice(offset, offset + size), error: null, status: 200 });
    }, 10);
    expect(requests).toEqual([[0, 10], [10, 10], [10, 1], [11, 1], [12, 1]]);
    expect(result).toEqual(cards);
  });
});

it("keeps the last successful ID on retry and stops on a short page", async () => {
  const requests: (string | undefined)[] = [];
  const cards = Array.from({ length: 10 }, (_, i) => ({ id: String(i) }));
  const result = await readFlashcardPages((offset, size, lastId) => {
    requests.push(lastId);
    return Promise.resolve(
      offset === 10 && size === 10
        ? { data: null, error: { code: "57014" }, status: 500 }
        : { data: cards.slice(offset, offset + size), error: null, status: 200 },
    );
  }, 10);
  expect(requests).toEqual([undefined, "9", "9"]);
  expect(result).toEqual(cards);
});
