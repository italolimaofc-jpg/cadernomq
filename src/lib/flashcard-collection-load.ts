type PageError = { code?: string };
type PageResult<T> = { data: T[] | null; error: PageError | null; status: number };
const canShrink = (error: PageError | null, status: number) =>
  [0, 413, 502, 503, 504].includes(status) || error?.code === "57014" || error?.code === "PGRST003";

/** Encoded photos can make even a page within the row limit too large. */
export async function readFlashcardPages<T extends { id: string }>(
  read: (offset: number, size: number) => PromiseLike<PageResult<T>>,
) {
  const cards = new Map<string, T>();
  for (let offset = 0, size = 50; ; ) {
    const { data, error, status } = await read(offset, size);
    if (error || !data) {
      if (size > 1 && canShrink(error, status)) {
        size = size === 50 ? 10 : 1;
        continue;
      }
      throw new Error("Não foi possível carregar os cartões.");
    }
    for (const card of data) cards.set(card.id, card);
    if (data.length < size) return [...cards.values()];
    offset += data.length;
  }
}
