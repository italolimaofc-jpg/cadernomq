type PageError = { code?: string };
type PageResult<T> = { data: T[] | null; error: PageError | null; status: number };
const canShrink = (error: PageError | null, status: number) =>
  [0, 413, 502, 503, 504].includes(status) || error?.code === "57014" || error?.code === "PGRST003";

/** Encoded photos can make even a page within the row limit too large. */
export async function readFlashcardPages<T extends { id: string }>(
  read: (offset: number, size: number, lastId?: string) => PromiseLike<PageResult<T>>,
  initialSize = 50,
) {
  const cards = new Map<string, T>();
  let lastId: string | undefined;
  for (let offset = 0, size = initialSize; ;) {
    const { data, error, status } = await read(offset, size, lastId);
    if (error || !data) {
      if (size > 1 && canShrink(error, status)) {
        size = size > 50 ? 50 : size > 10 ? 10 : 1;
        continue;
      }
      throw new Error("Não foi possível carregar os cartões.");
    }
    for (const card of data) cards.set(card.id, card);
    if (data.length < size) return [...cards.values()];
    const last = data.at(-1);
    if (!last) return [...cards.values()];
    lastId = last.id;
    offset += data.length;
  }
}
