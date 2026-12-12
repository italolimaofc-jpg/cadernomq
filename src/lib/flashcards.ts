import { useEffect, useState, useCallback } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { schedule, NEW_SRS, type Rating, type Mastery } from "./srs";
import type { CardDraft, ImageDraft, ParsedDeck } from "./flashcard-json";
import { isFlashcardImage, type ImageAnnotation } from "./flashcard-image";

export type Deck = {
  id: string;
  name: string;
  description: string | null;
  is_public?: boolean;
  image_source?: string | null;
  area: string;
  subject: string;
  created_at: string;
};

export type Flashcard = {
  id: string;
  deck_id: string;
  front: string;
  back: string;
  area: string;
  subject: string;
  tags: string[];
  difficulty: string | null;
  origin: string;
  image: string | null;
  image_side: "front" | "back";
  image_annotation?: ImageAnnotation | null;
  image_id?: string | null;
  image_position?: number | null;
  next_due: string | null;
  interval_days: number;
  ease: number;
  reps: number;
  mastery: Mastery;
  last_rating: Rating | null;
  created_at: string;
};

type DeckImage = { id: string; deck_id: string; position: number };
type State = { ready: boolean; decks: Deck[]; cards: Flashcard[]; deckImages: DeckImage[] };
let state: State = { ready: false, decks: [], cards: [], deckImages: [] };
const listeners = new Set<() => void>();
let started = false;
let loadGeneration = 0;
let cacheVersion = 0;
const CARD_PAGE_SIZE = 500;
let accountId: string | null = null;

function set(p: Partial<State>) {
  if (p.cards || p.decks || p.deckImages) cacheVersion++;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

// PostgREST caps unpaged responses. The oldest cards otherwise fill the response
// and recently added cards can appear to disappear after reloading the store.
async function readCards(column: "user_id" | "deck_id", value: string) {
  const cards = new Map<string, Flashcard>();
  for (let offset = 0; ; ) {
    const { data, error } = await supabase.from("flashcards").select("*").eq(column, value)
      .order("created_at").order("id").range(offset, offset + CARD_PAGE_SIZE - 1);
    if (error || !data) throw new Error("Não foi possível carregar os cartões.");
    if (!data.length) return [...cards.values()];
    for (const card of data as Flashcard[]) cards.set(card.id, card);
    offset += data.length;
    if (data.length < CARD_PAGE_SIZE) return [...cards.values()];
  }
}

async function load(session: Session | null): Promise<void> {
  const generation = ++loadGeneration;
  const version = cacheVersion;
  if (!session) return set({ ready: true, decks: [], cards: [], deckImages: [] });
  try {
    const [decks, cards, images] = await Promise.all([
      supabase.from("flashcard_decks").select("*").eq("user_id", session.user.id).order("created_at", { ascending: false }),
      readCards("user_id", session.user.id),
      supabase.from("flashcard_deck_images").select("id,deck_id,position"),
    ]);
    if (generation !== loadGeneration) return;
    if (version !== cacheVersion) return load(session);
    if (decks.error || (images.error && images.error.code !== "PGRST205")) {
      throw new Error("Não foi possível carregar os baralhos.");
    }
    set({ ready: true, decks: (decks.data ?? []) as Deck[], cards, deckImages: images.data ?? [] });
  } catch (error) {
    // A failed refresh must not replace the previous, valid list with an empty one.
    if (generation === loadGeneration) {
      console.warn("[flashcards] falha ao carregar a coleção", error);
      set({ ready: true });
    }
  }
}

export async function refreshFlashcards() {
  const { data: { session } } = await supabase.auth.getSession();
  if (started && session?.user.id && session.user.id === accountId) await load(session);
}

function start() {
  if (started) return;
  started = true;
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "TOKEN_REFRESHED") return;
    if (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
      const nextAccount = session?.user.id ?? null;
      if (nextAccount !== accountId) {
        accountId = nextAccount;
        set({ ready: false, decks: [], cards: [], deckImages: [] });
      }
      if (!session) void load(null);
      else setTimeout(() => { if (accountId === nextAccount) void load(session); }, 0);
    }
  });
}

async function cacheNewDeck(id: string, owner: string | null, preserveCards = false) {
  const [{ data: deck, error: deckError }, cards, { data: images, error: imageError }] = await Promise.all([
    supabase.from("flashcard_decks").select("*").eq("id", id).single(),
    readCards("deck_id", id),
    supabase.from("flashcard_deck_images").select("id,deck_id,position").eq("deck_id", id),
  ]);
  if (deckError || (imageError && imageError.code !== "PGRST205") || !deck) {
    throw new Error("Não foi possível carregar o baralho salvo.");
  }
  if (owner === accountId) {
    const currentCards = new Map(preserveCards ? state.cards.filter((card) => card.deck_id === id).map((card) => [card.id, card]) : []);
    set({
      decks: state.decks.some((d) => d.id === id)
        ? state.decks.map((d) => d.id === id ? deck as Deck : d) : [deck as Deck, ...state.decks],
      cards: [...state.cards.filter((c) => c.deck_id !== id),
        ...cards.map((card) => currentCards.get(card.id) ?? card)],
      deckImages: [...state.deckImages.filter((image) => image.deck_id !== id), ...(images ?? [])],
    });
  }
  return id;
}

export function flashcardImageKey(card: Flashcard) {
  return card.image_annotation ? card.image_id ?? card.deck_id : null;
}

export function flashcardImagePosition(card: Flashcard, positions: ReadonlyMap<string, number>) {
  return card.image_id ? positions.get(card.image_id) ?? 0 : card.image_annotation ? 1 : 0;
}

export async function getFlashcardImage(deckId: string, imageId: string) {
  const { data, error } = await supabase.from("flashcard_deck_images").select("image_source")
    .eq("deck_id", deckId).eq("id", imageId).single();
  if (error || !data) throw new Error("Não foi possível carregar a imagem.");
  return data.image_source;
}

async function verifyImage({ source, cards }: ImageDraft) {
  if (!isFlashcardImage(source) || !cards.length || cards.some((card) => !card.annotation || !card.back.trim())) {
    throw new Error("Preencha a imagem e as respostas dos cartões.");
  }
  const image = new Image();
  image.src = source;
  await image.decode().catch(() => { throw new Error("Não foi possível abrir a imagem do baralho."); });
}

function imageCardsPayload(cards: CardDraft[]) {
  return cards.map(({ front, back, area, subject, tags, difficulty, annotation }) =>
    ({ front, back, area, subject, tags, difficulty, annotation }));
}

async function persistReview(id: string, values: { interval_days: number; ease: number; reps: number; mastery: Mastery; last_rating: Rating; next_due: string }, log: { card_id: string; rating: Rating; interval_days: number; mastery: Mastery }) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const { error } = await supabase.from("flashcards").update(values).eq("id", id);
    if (!error) { await supabase.from("flashcard_reviews").insert(log); return; }
    if (error.code === "42501") return;
    await new Promise((r) => setTimeout(r, Math.min(30_000, 1000 * 2 ** attempt)));
  }
  console.warn("[flashcards] revisão não salva após várias tentativas", id);
}

export function useFlashcards() {
  const [s, setS] = useState<State>(state);
  useEffect(() => {
    const sync = () => setS(state);
    listeners.add(sync);
    start();
    sync();
    return () => void listeners.delete(sync);
  }, []);

  const createDeck = useCallback(async (d: { name: string; description?: string; area?: string; subject?: string }) => {
    const { data, error } = await supabase
      .from("flashcard_decks")
      .insert({ name: d.name.trim(), description: d.description?.trim() || null, area: d.area?.trim() || "Geral", subject: d.subject?.trim() || "Geral" })
      .select()
      .single();
    if (error || !data) throw new Error("Não foi possível criar o baralho.");
    set({ decks: [data as Deck, ...state.decks] });
    return data as Deck;
  }, []);

  const updateDeck = useCallback(async (id: string, values: Partial<Pick<Deck, "name" | "description" | "area" | "subject" | "is_public">>) => {
    const { error } = await supabase.from("flashcard_decks").update(values).eq("id", id);
    if (error) throw new Error("Não foi possível salvar o baralho.");
    set({ decks: state.decks.map((d) => (d.id === id ? { ...d, ...values } : d)) });
  }, []);

  const deleteDeck = useCallback(async (id: string) => {
    const { error } = await supabase.from("flashcard_decks").delete().eq("id", id);
    if (error) throw new Error("Não foi possível excluir o baralho.");
    set({
      decks: state.decks.filter((d) => d.id !== id), cards: state.cards.filter((c) => c.deck_id !== id),
      deckImages: state.deckImages.filter((image) => image.deck_id !== id),
    });
  }, []);

  const duplicateDeck = useCallback(async (id: string) => {
    const owner = accountId;
    const { data, error } = await supabase.rpc("fork_deck", { target_deck_id: id });
    if (error || !data) throw new Error("Não foi possível duplicar o baralho.");
    return cacheNewDeck(data, owner);
  }, []);

  const createImageDeck = useCallback(async (
    deck: { name: string; description?: string; area?: string; subject?: string },
    imageSource: string,
    cards: CardDraft[],
  ) => {
    if (!deck.name.trim()) throw new Error("Dê um nome ao baralho.");
    const owner = accountId;
    await verifyImage({ source: imageSource, cards });
    if (owner !== accountId) throw new Error("A conta mudou durante a importação.");
    const { data, error } = await supabase.rpc("create_image_flashcard_deck", {
      p_name: deck.name.trim(),
      p_description: deck.description?.trim() || null,
      p_area: deck.area?.trim() || "Geral",
      p_subject: deck.subject?.trim() || "Geral",
      p_image_source: imageSource,
      p_cards: imageCardsPayload(cards),
    });
    if (error || !data) throw new Error("Não foi possível salvar o baralho por imagem.");
    return cacheNewDeck(data, owner);
  }, []);

  const appendDeckImage = useCallback(async (deckId: string, source: string, cards: CardDraft[], imageId: string) => {
    const owner = accountId;
    await verifyImage({ source, cards });
    if (owner !== accountId) throw new Error("A conta mudou durante o envio.");
    const { data: id, error } = await supabase.rpc("append_flashcard_deck_image", {
      p_deck_id: deckId, p_source: source, p_cards: imageCardsPayload(cards), p_image_id: imageId,
    });
    if (error || !id) throw new Error("Não foi possível adicionar a imagem ao baralho.");
    await cacheNewDeck(deckId, owner, true);
  }, []);

  const importDeckImages = useCallback(async (deckId: string | null, parsed: ParsedDeck) => {
    const owner = accountId;
    for (const image of parsed.images) await verifyImage(image);
    if (owner !== accountId) throw new Error("A conta mudou durante a importação.");
    const { data: id, error } = await supabase.rpc("import_flashcard_deck_images", {
      p_deck_id: deckId,
      p_name: parsed.deck,
      p_images: parsed.images.map(({ source, cards }) => ({ source, cards: imageCardsPayload(cards) })),
      p_cards: parsed.cards.map(({ front, back, area, subject, tags, difficulty, image, image_side }) =>
        ({ front, back, area, subject, tags, difficulty, image, image_side })),
    });
    if (error || !id) throw new Error("Não foi possível importar as imagens do baralho.");
    return cacheNewDeck(id, owner, !!deckId);
  }, []);

  const addCards = useCallback(async (deckId: string, drafts: CardDraft[], origin = "manual") => {
    if (!drafts.length) return;
    const owner = accountId;
    const { data, error } = await supabase
      .from("flashcards")
      .insert(drafts.map((c) => ({ deck_id: deckId, front: c.front, back: c.back, area: c.area, subject: c.subject, tags: c.tags, difficulty: c.difficulty, image: c.image ?? null, image_side: c.image_side ?? "back", origin })))
      .select();
    if (error || !data?.length) throw new Error("Não foi possível confirmar o salvamento dos cartões.");
    if (accountId !== owner) return;
    const confirmed = new Map((data as Flashcard[]).map((card) => [card.id, card]));
    set({ cards: [...state.cards.filter((card) => !confirmed.has(card.id)), ...confirmed.values()] });
    if (data.length < drafts.length) await cacheNewDeck(deckId, owner, true);
  }, []);

  const updateCard = useCallback(async (id: string, values: Partial<Pick<Flashcard, "front" | "back" | "area" | "subject" | "tags" | "difficulty" | "image" | "image_side" | "image_annotation">>) => {
    const { error } = await supabase.from("flashcards").update(values).eq("id", id);
    if (error) throw new Error("Não foi possível salvar o cartão.");
    set({ cards: state.cards.map((c) => (c.id === id ? { ...c, ...values } : c)) });
  }, []);

  const deleteCard = useCallback(async (id: string) => {
    const { error } = await supabase.from("flashcards").delete().eq("id", id);
    if (error) throw new Error("Não foi possível excluir o cartão.");
    set({ cards: state.cards.filter((c) => c.id !== id) });
  }, []);

  const duplicateCard = useCallback(async (id: string) => {
    const c = state.cards.find((x) => x.id === id);
    if (!c) return;
    await addCards(c.deck_id, [{ front: c.front, back: c.back, area: c.area, subject: c.subject, tags: c.tags, difficulty: c.difficulty, image: c.image, image_side: c.image_side }], c.origin);
  }, []);

  /** Records a review: updates the card's SRS state and logs the review. */
  const reviewCard = useCallback(async (card: Flashcard, rating: Rating) => {
    const current = state.cards.find((c) => c.id === card.id) ?? card;
    const cur = { intervalDays: current.interval_days, ease: current.ease, reps: current.reps, mastery: current.mastery };
    const next = schedule(cur.mastery === "novo" ? NEW_SRS : cur, rating);
    const values = {
      interval_days: next.intervalDays,
      ease: next.ease,
      reps: next.reps,
      mastery: next.mastery,
      last_rating: rating,
      next_due: new Date(next.nextDue).toISOString(),
    };
    // Optimistic: update local state now, persist in the background with retries.
    set({ cards: state.cards.map((c) => (c.id === card.id ? { ...c, ...values } : c)) });
    void persistReview(card.id, values, { card_id: card.id, rating, interval_days: next.intervalDays, mastery: next.mastery });
  }, []);

  return { ...s, createDeck, createImageDeck, appendDeckImage, importDeckImages, updateDeck, deleteDeck, duplicateDeck, addCards, updateCard, deleteCard, duplicateCard, reviewCard };
}
