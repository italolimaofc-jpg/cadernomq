// @vitest-environment node
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { parseDeckJson, type CardDraft } from "@/lib/flashcard-json";
import { imageMaskOnly } from "@/lib/flashcard-image";
import { NEW_SRS, schedule } from "@/lib/srs";

const db = new PGlite();
const author = "10000000-0000-4000-8000-000000000001";
const reader = "10000000-0000-4000-8000-000000000002";
const source = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1kAAAAASUVORK5CYII=";
const drafts = ["Tálamo", "Córtex", "Cerebelo", "Tronco"].map((back, index) => ({
  front: index === 3 ? "Máscara 4" : `Seta ${index + 1}`, back, area: "Anatomia", subject: "Encéfalo", tags: ["neuro"], difficulty: null,
  annotation: index === 3 ? imageMaskOnly({ x: .75, y: .1, width: .2, height: .1 }) :
    { tip: { x: .5, y: .5 }, label: { x: index / 4, y: .2 }, color: "#efb863",
      mask: { x: index / 4, y: .1, width: .2, height: .1 } },
}));
const migrations = new URL("../../drizzle/migrations/", import.meta.url);
let legacyDeck: string;
let existingImageDeck: string;

async function as<T>(account: string, action: () => Promise<T>) {
  await db.query("SELECT set_config('test.uid', $1, false)", [account]);
  await db.exec("SET ROLE authenticated");
  try { return await action(); }
  finally { await db.exec("RESET ROLE"); }
}

async function createDeck(name: string, image: string, cards: CardDraft[]) {
  return (await db.query<{ id: string }>(
    "SELECT public.create_image_flashcard_deck($1, NULL, 'Anatomia', 'Encéfalo', $2, $3) AS id",
    [name, image, JSON.stringify(cards)],
  )).rows[0]!.id;
}

const fork = async (id: string) => (await db.query<{ id: string }>(
  "SELECT public.fork_deck($1) AS id", [id],
)).rows[0]!.id;
const download = async (id: string) => (await db.query<{ payload: unknown }>(
  "SELECT public.export_public_flashcard_deck($1) AS payload", [id],
)).rows[0]!.payload;

async function studyCards(id: string) {
  return (await db.query<{
    id: string; image: string | null; image_annotation: unknown; image_position: number;
    front: string; back: string; reps: number; last_rating: string | null; next_due: Date | null;
  }>(
    "SELECT id, image, image_annotation, image_position, front, back, reps, last_rating, next_due FROM public.flashcards WHERE deck_id = $1 ORDER BY image_position",
    [id],
  )).rows;
}

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE public.summaries (user_id uuid, is_public boolean, created_at timestamptz);
    CREATE TABLE public.profiles (id uuid, display_name text);
  `);
  for (const tag of ["0008_create_flashcards_module", "0010_flashcard_image_side", "0016_community_decks_duplicates"]) {
    await db.exec(await readFile(new URL(`${tag}.sql`, migrations), "utf8"));
  }
  legacyDeck = await as(author, async () => {
    const { rows } = await db.query<{ id: string }>(
      "INSERT INTO public.flashcard_decks (name, is_public) VALUES ('Baralho antigo', true) RETURNING id",
    );
    const id = rows[0]!.id;
    await db.query("INSERT INTO public.flashcards (deck_id, front, back, image, image_side) VALUES ($1, 'Frente', 'Verso', $2, 'front')", [id, source]);
    return id;
  });
  const { entries } = JSON.parse(await readFile(new URL("meta/_journal.json", migrations), "utf8"));
  const tags = entries.map((entry: { tag: string }) => entry.tag);
  const imageMigration = tags.indexOf("0024_image_flashcard_decks");
  expect(imageMigration).toBeGreaterThanOrEqual(0);
  expect(tags.slice(imageMigration, imageMigration + 2))
    .toEqual(["0024_image_flashcard_decks", "0025_multiple_flashcard_deck_images"]);
  await db.exec(await readFile(new URL("0024_image_flashcard_decks.sql", migrations), "utf8"));
  existingImageDeck = await as(author, () => createDeck("Baralho por imagem existente", source, drafts));
  await db.exec(await readFile(new URL("0025_multiple_flashcard_deck_images.sql", migrations), "utf8"));
}, 20_000);

afterAll(async () => { await db.close(); });

it("persiste apenas uma imagem e uma revisão, publica, copia e reimporta sem histórico", async () => {
  const deck = await as(author, () => createDeck("Meu encéfalo", source, drafts));
  const original = await as(author, () => studyCards(deck));
  expect(original.map((c) => c.image_position)).toEqual([1, 2, 3, 4]);
  expect(original.every((c) => c.image === null)).toBe(true);
  expect(original.map((c) => c.image_annotation)).toEqual(drafts.map((c) => c.annotation));

  await as(reader, async () => {
    expect((await db.query("SELECT image_source FROM public.flashcard_decks WHERE id = $1", [deck])).rows).toEqual([]);
    expect(await studyCards(deck)).toEqual([]);
    expect(await download(deck)).toBeNull();
    await expect(fork(deck)).rejects.toThrow("deck not found");
  });

  await as(author, async () => {
    const card = original[3]!;
    const next = schedule(NEW_SRS, "sei");
    await db.query(
      "UPDATE public.flashcards SET reps = $2, interval_days = $3, ease = $4, mastery = $5, last_rating = 'sei', next_due = $6 WHERE id = $1",
      [card.id, next.reps, next.intervalDays, next.ease, next.mastery, new Date(next.nextDue).toISOString()],
    );
    await db.query("INSERT INTO public.flashcard_reviews (card_id, rating) VALUES ($1, 'sei')", [card.id]);
    await db.query("UPDATE public.flashcard_decks SET is_public = true WHERE id = $1", [deck]);
  });
  const reloaded = await as(author, () => studyCards(deck));
  expect(reloaded.slice(0, 3)).toEqual(original.slice(0, 3));
  expect(reloaded[3]).toMatchObject({ reps: 1, last_rating: "sei", next_due: expect.any(Date) });
  const [copy, reimported] = await as(reader, async () => {
    expect((await db.query("SELECT image_source FROM public.flashcard_decks WHERE id = $1", [deck])).rows).toEqual([{ image_source: source }]);
    expect(await studyCards(deck)).toEqual([]);
    expect((await db.query("SELECT card_id FROM public.flashcard_reviews")).rows).toEqual([]);
    const payload = await download(deck);
    expect(JSON.stringify(payload)).not.toMatch(/next_due|reps|last_rating|user_id|card_id/);
    const parsed = parseDeckJson(JSON.stringify(payload));
    const image = parsed.images[0]!;
    expect(image.source).toBe(source);
    expect(image.cards).toEqual(drafts);
    const copyId = await fork(deck);
    const importedId = await createDeck(parsed.deck, image.source, image.cards);
    for (const id of [copyId, importedId]) {
      expect((await db.query("SELECT image_source, is_public FROM public.flashcard_decks WHERE id = $1", [id])).rows)
        .toEqual([{ image_source: source, is_public: false }]);
      const cards = await studyCards(id);
      expect(new Set([...cards, ...original].map((c) => c.id)).size).toBe(8);
      expect(cards.map(({ id: _id, ...card }) => card)).toEqual(original.map(({ id: _id, ...card }) => card));
    }
    return [copyId, importedId];
  });
  await as(author, async () => {
    for (const id of [copy, reimported]) {
      expect((await db.query("SELECT id FROM public.flashcard_decks WHERE id = $1", [id])).rows).toEqual([]);
      expect(await studyCards(id)).toEqual([]);
      await expect(fork(id)).rejects.toThrow("deck not found");
    }
    await db.query("UPDATE public.flashcard_decks SET is_public = false WHERE id = $1", [deck]);
  });
  await as(reader, async () => {
    expect(await download(deck)).toBeNull();
    await expect(fork(deck)).rejects.toThrow("deck not found");
    expect(await studyCards(copy)).toHaveLength(4);
  });
});

it("mantém baralhos anteriores e desfaz a criação se uma coordenada for inválida", async () => {
  await as(reader, async () => {
    expect(await studyCards(legacyDeck)).toMatchObject([{ front: "Frente", back: "Verso", image: source, image_annotation: null }]);
    expect(await studyCards(await fork(legacyDeck))).toMatchObject([{ front: "Frente", back: "Verso", image: source }]);
    const invalid = { ...drafts[0]!, annotation: { tip: { x: 2, y: 0 }, label: { x: 0, y: 0 } } };
    await expect(createDeck("Inválido", source, [invalid])).rejects.toThrow("flashcard_annotation_shape");
    const invalidColor = { ...drafts[0]!, annotation: { ...drafts[0]!.annotation, color: "url(#invalida)" } };
    await expect(createDeck("Inválido", source, [invalidColor])).rejects.toThrow("flashcard_annotation_shape");
    expect((await db.query("SELECT id FROM public.flashcard_decks WHERE name = 'Inválido'")).rows).toEqual([]);
  });
});

it("anexa outra imagem ao baralho existente e preserva os grupos na publicação, cópia e reimportação", async () => {
  const secondSource = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=";
  const secondDrafts = drafts.slice(0, 2).map((draft, index) => ({
    ...draft, back: index === 0 ? "Artéria cerebral" : "Hipocampo",
  }));
  const append = async (id: string, image: string, cards: CardDraft[], requestId: string | null = null) => (await db.query<{ id: string }>(
    "SELECT public.append_flashcard_deck_image($1, $2, $3, $4) AS id", [id, image, JSON.stringify(cards), requestId],
  )).rows[0]!.id;
  const importImages = async (target: string | null, data: ReturnType<typeof parseDeckJson>) => (await db.query<{ id: string }>(
    "SELECT public.import_flashcard_deck_images($1, $2, $3, $4) AS id",
    [target, data.deck, JSON.stringify(data.images), JSON.stringify(data.cards)],
  )).rows[0]!.id;
  const exportDeck = async (id: string) => (await db.query<{ payload: unknown }>(
    "SELECT public.export_flashcard_deck($1) AS payload", [id],
  )).rows[0]!.payload;

  const original = await as(author, () => studyCards(existingImageDeck));
  const secondId = await as(author, async () => {
    const requestId = "20000000-0000-4000-8000-000000000001";
    const id = await append(existingImageDeck, secondSource, secondDrafts, requestId);
    expect(await append(existingImageDeck, secondSource, secondDrafts, requestId)).toBe(id);
    expect((await db.query("SELECT id, image_source, position FROM public.flashcard_deck_images WHERE deck_id = $1", [existingImageDeck])).rows)
      .toEqual([{ id, image_source: secondSource, position: 2 }]);
    expect((await db.query("SELECT id FROM public.flashcard_decks WHERE name = 'Baralho por imagem existente'")).rows)
      .toEqual([{ id: existingImageDeck }]);
    const { rows: [card] } = await db.query<{ id: string }>(
      "SELECT id FROM public.flashcards WHERE image_id = $1 AND image_position = 2", [id],
    );
    await db.query("UPDATE public.flashcards SET reps = 1, last_rating = 'sei', next_due = now() WHERE id = $1", [card!.id]);
    await db.query("INSERT INTO public.flashcard_reviews (card_id, rating) VALUES ($1, 'sei')", [card!.id]);
    expect((await studyCards(existingImageDeck)).filter((c) => original.some((before) => before.id === c.id))).toEqual(original);
    const saved = (await studyCards(existingImageDeck)).filter((c) => c.back === "Hipocampo" || c.back === "Artéria cerebral");
    expect(saved).toMatchObject([{ back: "Artéria cerebral", last_rating: null }, { back: "Hipocampo", last_rating: "sei" }]);
    await db.query("INSERT INTO public.flashcards (deck_id, front, back) VALUES ($1, 'Frente de texto', 'Verso de texto')", [existingImageDeck]);
    return id;
  });

  await as(reader, async () => {
    expect((await db.query("SELECT id FROM public.flashcard_deck_images WHERE id = $1", [secondId])).rows).toEqual([]);
    expect(await exportDeck(existingImageDeck)).toBeNull();
    await expect(append(existingImageDeck, secondSource, secondDrafts)).rejects.toThrow("deck not found");
    await expect(fork(existingImageDeck)).rejects.toThrow("deck not found");
  });
  await as(author, () => db.query("UPDATE public.flashcard_decks SET is_public = true WHERE id = $1", [existingImageDeck]));

  await as(reader, async () => {
    const payload = await download(existingImageDeck);
    expect(JSON.stringify(payload)).not.toMatch(/next_due|reps|last_rating|user_id|card_id/);
    const parsed = parseDeckJson(JSON.stringify(payload));
    expect(parsed.images).toEqual([{ source, cards: drafts }, { source: secondSource, cards: secondDrafts }]);
    expect(parsed.cards).toMatchObject([{ front: "Frente de texto", back: "Verso de texto" }]);
    await expect(append(existingImageDeck, secondSource, secondDrafts)).rejects.toThrow("deck not found");
    expect(await studyCards(existingImageDeck)).toEqual([]);
    for (const id of [await fork(existingImageDeck), await importImages(null, parsed)]) {
      expect((await db.query("SELECT is_public FROM public.flashcard_decks WHERE id = $1", [id])).rows).toEqual([{ is_public: false }]);
      const copied = parseDeckJson(JSON.stringify(await exportDeck(id)));
      expect(copied.images).toEqual(parsed.images);
      expect(copied.cards).toEqual(parsed.cards);
      expect((await studyCards(id)).map((card) => [card.reps, card.last_rating, card.next_due]))
        .toEqual(Array.from({ length: 7 }, () => [0, null, null]));
      expect((await db.query("SELECT card_id FROM public.flashcard_reviews")).rows).toEqual([]);
    }
    await expect(importImages(null, {
      ...parsed, deck: "Importação inválida", images: [parsed.images[0]!, { ...parsed.images[1]!, source: "invalida" }],
    })).rejects.toThrow();
    expect((await db.query("SELECT id FROM public.flashcard_decks WHERE name = 'Importação inválida'")).rows).toEqual([]);
  });
});
