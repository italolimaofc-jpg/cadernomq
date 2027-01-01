import { mediaFields } from "./card-media";
import { readFlashcardPages } from "./flashcard-collection-load";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useCallback } from "react";
import { useSession } from "@/lib/store";
import { supabase } from "@/integrations/supabase/client";
import { schedule, NEW_SRS, type Rating, type Mastery } from "./srs";
import type { CardDraft, ImageDraft, ParsedDeck } from "./flashcard-json";
import { isFlashcardImage, type ImageAnnotation } from "./flashcard-image";
import { trackWebWrite } from "./web-release";
import { sendReviewEvent, type ReviewEvent } from "./flashcard-review-events";
import { toast } from "sonner";

export type Deck = {
  id: string;
  name: string;
  description: string | null;
  is_public?: boolean;
  image_source?: string | null;
  hierarchy_path?: string[] | null;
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
  front_images?: string[];
  back_images?: string[];
  front_count?: number;
  back_count?: number;
  media_version?: string | null;
  image?: string | null;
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
export type FlashcardOverview = Pick<
  Flashcard,
  "id" | "deck_id" | "area" | "difficulty" | "next_due" | "mastery" | "created_at"
>;
type Scope = "decks" | "overview" | "due" | "scheduled" | `deck:${string}`;
type State = {
  owner: string | null;
  scope: Scope | null;
  ready: boolean;
  decksReady: boolean;
  loadError: "decks" | "cards" | "images" | null;
  decks: Deck[];
  cards: Flashcard[];
  overview: FlashcardOverview[];
  deckImages: DeckImage[];
};
const emptyState: State = {
  owner: null,
  scope: null,
  ready: false,
  decksReady: false,
  loadError: null,
  decks: [],
  cards: [],
  overview: [],
  deckImages: [],
};
let state = emptyState;
const listeners = new Set<() => void>();
let activeLoad: AbortController | undefined;
let loadGeneration = 0;
let cacheVersion = 0;
let accountId: string | null = null;
const subscribers = new Map<symbol, { owner: string; scope: Scope }>();

function cardOverview({
  id,
  deck_id,
  area,
  difficulty,
  next_due,
  mastery,
  created_at,
}: Flashcard): FlashcardOverview {
  return { id, deck_id, area, difficulty, next_due, mastery, created_at };
}

function set(p: Partial<State>, trackMutation = true) {
  if (trackMutation && (p.cards || p.decks || p.deckImages)) cacheVersion++;
  if (trackMutation && p.cards && state.scope === "overview") {
    const previous = new Map(state.cards.map((card) => [card.id, card]));
    const overview = new Map(state.overview.map((card) => [card.id, card]));
    for (const card of p.cards) {
      if (previous.get(card.id) !== card) overview.set(card.id, cardOverview(card));
      previous.delete(card.id);
    }
    for (const deleted of previous.keys()) overview.delete(deleted);
    p.overview = [...overview.values()];
  }
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

// Encoded media is read only for a visible card or an explicit export/download.
export const CARD_FIELDS =
  "id,deck_id,front,back,area,subject,tags,difficulty,origin,front_count,back_count,media_version,image_side,image_annotation,image_id,image_position,next_due,interval_days,ease,reps,mastery,last_rating,created_at";
export const OVERVIEW_FIELDS = "id,deck_id,area,difficulty,next_due,mastery,created_at";
const DECK_LIST_FIELDS =
  "id,name,description,is_public,area,subject,created_at,flashcard_deck_paths(path)";
type DeckWithPath = Deck & { flashcard_deck_paths?: { path: string[] } | null };
function deckFromRow(row: DeckWithPath): Deck {
  const { flashcard_deck_paths, ...deck } = row;
  return { ...deck, hierarchy_path: flashcard_deck_paths?.path ?? null };
}

function readCards(
  owner: string,
  scope: Exclude<Scope, "decks" | "overview">,
  signal?: AbortSignal,
) {
  const due = new Date().toISOString();
  return readFlashcardPages<Flashcard>(async (offset, size) => {
    signal?.throwIfAborted();
    let query = supabase
      .from("flashcards")
      .select(CARD_FIELDS)
      .eq("user_id", owner)
      .order("created_at")
      .order("id")
      .range(offset, offset + size - 1);
    if (scope.startsWith("deck:")) query = query.eq("deck_id", scope.slice(5));
    else if (scope === "scheduled") query = query.lte("next_due", due);
    else query = query.or(`next_due.is.null,next_due.lte.${due}`);
    const result = await (signal ? query.abortSignal(signal) : query);
    return { ...result, data: result.data as Flashcard[] | null };
  }, 100);
}

function readOverview(owner: string, signal: AbortSignal) {
  // Only this projection has a unique, immutable sort key. Keep deck and
  // review ordering intact, and retry a smaller page from the same cursor.
  return readFlashcardPages<FlashcardOverview>(async (_offset, size, lastId) => {
    signal.throwIfAborted();
    let query = supabase.from("flashcards").select(OVERVIEW_FIELDS).eq("user_id", owner);
    if (lastId) query = query.gt("id", lastId);
    const result = await query
      .order("id")
      .limit(size)
      .abortSignal(signal)
      .returns<FlashcardOverview[]>();
    const first = result.data?.[0];
    if (lastId && first && first.id <= lastId) {
      throw new Error("Não foi possível carregar os cartões.");
    }
    return result;
  }, 1000);
}

async function readDeckList(owner: string, signal: AbortSignal) {
  const data = await readFlashcardPages<DeckWithPath>(async (_offset, size, lastId) => {
    signal.throwIfAborted();
    let query = supabase
      .from("flashcard_decks")
      .select(DECK_LIST_FIELDS)
      .eq("user_id", owner)
      .order("id")
      .limit(size);
    if (lastId) query = query.gt("id", lastId);
    const result = await query.abortSignal(signal).returns<DeckWithPath[]>();
    if (lastId && result.data?.[0] && result.data[0].id <= lastId)
      throw Error("Página de baralhos inválida.");
    return result;
  }, 300);
  return {
    data: data
      .map(deckFromRow)
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""))),
    error: null,
  };
}

export function useFlashcardDeckOptions(owner: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["flashcard-deck-options", owner],
    enabled: !!owner && enabled,
    queryFn: async ({ signal }) => {
      const result = await bounded(signal, 9_000, (request) => readDeckList(owner!, request));
      if (result.error) throw result.error;
      return result.data as Deck[];
    },
    staleTime: 30_000,
  });
}

async function readCardPhoto(id: string, signal?: AbortSignal) {
  const query = supabase.from("flashcards").select("image,front_images,back_images").eq("id", id);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).single();
  if (error || !data) throw new Error("Não foi possível carregar a imagem do cartão.");
  return data;
}

function photoQuery(id: string | undefined, owner: string | undefined) {
  return {
    queryKey: ["flashcard-photo", owner, id],
    queryFn: ({ signal }: { signal: AbortSignal }) => readCardPhoto(id!, signal),
    staleTime: 60_000,
    gcTime: 120_000,
    retry: 1,
  };
}

export function useFlashcardPhoto(card: Flashcard | undefined, enabled: boolean, owner?: string) {
  const query = useQuery({
    ...photoQuery(card?.id, owner),
    queryKey: ["flashcard-photo", owner, card?.id, card?.media_version],
    enabled: !!owner && !!card && enabled && card.image === undefined && !card.image_annotation,
  });
  return {
    ...query,
    ...mediaFields(card?.image !== undefined ? card : (query.data ?? {})),
    image: card?.image !== undefined ? card.image : query.data?.image,
    loadingPhoto:
      query.fetchStatus === "fetching" && query.data === undefined && card?.image === undefined,
    photoError: card?.image === undefined && query.isError,
  };
}

export function usePrefetchCardPhoto(
  card: Flashcard | undefined,
  enabled: boolean,
  owner?: string,
) {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || !owner || !card || card.image !== undefined || card.image_annotation) return;
    const query = photoQuery(card.id, owner);
    query.queryKey.push(card.media_version ?? undefined);
    void client.prefetchQuery(query);
    return () => {
      const cached = client.getQueryCache().find({ queryKey: query.queryKey, exact: true });
      if (!cached?.getObserversCount())
        void client.cancelQueries({ queryKey: query.queryKey, exact: true });
    };
  }, [card, client, enabled, owner]);
}

export function useSubjectFlashcards(owner: string | undefined, subject: string | undefined) {
  return useQuery({
    queryKey: ["flashcard-subject", owner, subject],
    enabled: !!owner && !!subject,
    queryFn: ({ signal }) =>
      bounded(signal, 15_000, (request) => {
        const filter = subject!.replace(/[\\%_*]/g, "\\$&");
        return readFlashcardPages<{ id: string; subject: string; front: string; back: string }>(
          (offset, size) => {
            request.throwIfAborted();
            return supabase
              .from("flashcards")
              .select("id,subject,front,back")
              .eq("user_id", owner!)
              .ilike("subject", filter)
              .order("created_at")
              .order("id")
              .range(offset, offset + size - 1)
              .abortSignal(request);
          },
          100,
        );
      }),
    staleTime: 30_000,
  });
}

/** Only explicit downloads/exports need all the images from one deck. */
export async function withDeckPhotos(deckId: string, cards: Flashcard[]) {
  const owner = accountId;
  if (!owner) throw new Error("Entre na conta para carregar as imagens.");
  const media = await readFlashcardPages<{
    id: string;
    image: string | null;
    front_images: string[];
    back_images: string[];
  }>(async (offset, size) => {
    return await supabase
      .from("flashcards")
      .select("id,image,front_images,back_images")
      .eq("deck_id", deckId)
      .eq("user_id", owner)
      .or("image.not.is.null,media_version.not.is.null")
      .order("id")
      .range(offset, offset + size - 1);
  }, 10);
  if (owner !== accountId) throw new Error("A conta mudou durante o download.");
  const byId = new Map(media.map((row) => [row.id, row]));
  return cards.map((card) => ({ ...card, image: null, ...byId.get(card.id) }));
}

/** Keep a broken request from holding the loading state indefinitely. */
async function bounded<T>(
  parent: AbortSignal,
  ms: number,
  run: (signal: AbortSignal) => PromiseLike<T>,
): Promise<T> {
  const request = new AbortController();
  const cancel = () => request.abort();
  parent.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, ms);
  try {
    parent.throwIfAborted();
    return await new Promise<T>((resolve, reject) => {
      request.signal.addEventListener(
        "abort",
        () => reject(new Error("Tempo de carregamento excedido.")),
        { once: true },
      );
      Promise.resolve()
        .then(() => run(request.signal))
        .then(resolve, reject);
    });
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", cancel);
  }
}

async function load(owner: string, scope: Scope): Promise<void> {
  activeLoad?.abort();
  const request = new AbortController();
  activeLoad = request;
  const generation = ++loadGeneration;
  const version = cacheVersion;
  const current = () =>
    generation === loadGeneration && owner === accountId && scope === state.scope;
  const deckId = scope.startsWith("deck:") ? scope.slice(5) : null;
  const detailed = scope !== "overview" && scope !== "decks";
  const deckRequest = bounded<{data:Deck[]|null;error:unknown}>(request.signal, 9_000, (signal) => {
    if (deckId)
      return supabase
        .from("flashcard_decks")
        .select("*,flashcard_deck_paths(path)")
        .eq("user_id", owner)
        .eq("id", deckId)
        .abortSignal(signal)
        .returns<DeckWithPath[]>()
        .then((result) => ({ ...result, data: result.data?.map(deckFromRow) ?? null }));
    return readDeckList(owner, signal);
  })
    .then((result) => {
      if (result.error) throw result.error;
      const decks = (result.data ?? []) as Deck[];
      if (current())
        set(
          { decksReady: true, ...(version === cacheVersion ? { decks } : {}), loadError: null },
          false,
        );
      return decks;
    })
    .catch((error) => {
      if (current()) set({ decksReady: true, loadError: "decks" }, false);
      throw error;
    });

  // Do not compete with the first deck-list request for the connection.
  const afterDecks = scope === "overview" ? deckRequest.catch(() => undefined) : Promise.resolve();
  const [decks, cards, images, overview] = await Promise.allSettled([
    deckRequest,
    detailed
      ? bounded(request.signal, 22_000, (signal) => readCards(owner, scope, signal))
      : Promise.resolve([]),
    detailed
      ? bounded(request.signal, 10_000, (signal) => {
          const query = supabase.from("flashcard_deck_images").select("id,deck_id,position");
          return (deckId ? query.eq("deck_id", deckId) : query).abortSignal(signal);
        })
      : Promise.resolve(null),
    scope === "overview"
      ? afterDecks.then(() =>
          bounded(request.signal, 22_000, (signal) => readOverview(owner, signal)),
        )
      : Promise.resolve([]),
  ]);
  if (!current()) return;
  if (version !== cacheVersion) return load(owner, scope);

  const nextDecks = decks.status === "fulfilled" ? decks.value : null;
  const nextCards = cards.status === "fulfilled" ? cards.value : null;
  const nextOverview = overview.status === "fulfilled" ? overview.value : null;
  const nextImages =
    images.status === "fulfilled" &&
    (!images.value?.error || images.value.error.code === "PGRST205")
      ? (images.value?.data ?? [])
      : null;
  const loadError = !nextDecks
    ? "decks"
    : !nextCards || !nextOverview
      ? "cards"
      : !nextImages
        ? "images"
        : null;
  set(
    {
      ready: true,
      decksReady: true,
      loadError,
      ...(nextDecks ? { decks: nextDecks } : {}),
      ...(nextCards ? { cards: nextCards } : {}),
      ...(nextOverview ? { overview: nextOverview } : {}),
      ...(nextImages ? { deckImages: nextImages } : {}),
    },
    false,
  );
  if (activeLoad === request) activeLoad = undefined;
}

export async function refreshFlashcards() {
  if (accountId && state.scope) await load(accountId, state.scope);
}

function selectScope(owner: string | null) {
  const scopes = [...subscribers.values()]
    .filter((item) => item.owner === owner)
    .map((item) => item.scope);
  const scope =
    scopes.reverse().find((item) => item !== "decks" && item !== "overview") ??
    (scopes.includes("overview") ? "overview" : scopes.at(-1)) ??
    null;
  if (owner === accountId && state.scope === scope) return;
  loadGeneration++;
  activeLoad?.abort();
  activeLoad = undefined;
  accountId = owner;
  set({ ...emptyState, owner, scope, ready: !owner, decksReady: !owner }, false);
  if (owner && scope) void load(owner, scope);
}

function useAccountCollection(scope: Scope) {
  const { ready, session } = useSession();
  const owner = session?.user.id ?? null;
  useEffect(() => {
    if (!ready) return;
    const token = Symbol();
    if (owner) subscribers.set(token, { owner, scope });
    selectScope(owner);
    return () => {
      subscribers.delete(token);
      queueMicrotask(() => {
        if (accountId === owner) selectScope(owner);
      });
    };
  }, [owner, ready, scope]);
  return owner;
}

async function cacheNewDeck(id: string, owner: string | null, preserveCards = false) {
  const [{ data: deck, error: deckError }, cards, { data: images, error: imageError }] =
    await Promise.all([
      supabase.from("flashcard_decks").select("*,flashcard_deck_paths(path)").eq("id", id).single(),
      owner ? readCards(owner, `deck:${id}`) : Promise.resolve([]),
      supabase.from("flashcard_deck_images").select("id,deck_id,position").eq("deck_id", id),
    ]);
  if (deckError || (imageError && imageError.code !== "PGRST205") || !deck) {
    throw new Error("Não foi possível carregar o baralho salvo.");
  }
  if (owner === accountId) {
    const mappedDeck = deckFromRow(deck as DeckWithPath);
    const currentCards = new Map(
      preserveCards
        ? state.cards.filter((card) => card.deck_id === id).map((card) => [card.id, card])
        : [],
    );
    set({
      decks: state.decks.some((d) => d.id === id)
        ? state.decks.map((d) => (d.id === id ? mappedDeck : d))
        : [mappedDeck, ...state.decks],
      cards: [
        ...state.cards.filter((c) => c.deck_id !== id),
        ...cards.map((card) => currentCards.get(card.id) ?? card),
      ],
      deckImages: [...state.deckImages.filter((image) => image.deck_id !== id), ...(images ?? [])],
    });
  }
  return id;
}

export function flashcardImageKey(card: Flashcard) {
  return card.image_annotation ? (card.image_id ?? card.deck_id) : null;
}

export function flashcardImagePosition(card: Flashcard, positions: ReadonlyMap<string, number>) {
  return card.image_id ? (positions.get(card.image_id) ?? 0) : card.image_annotation ? 1 : 0;
}

export async function getFlashcardImage(
  deckId: string,
  imageId: string | null,
  signal?: AbortSignal,
) {
  const query = imageId
    ? supabase
        .from("flashcard_deck_images")
        .select("image_source")
        .eq("deck_id", deckId)
        .eq("id", imageId)
    : supabase.from("flashcard_decks").select("image_source").eq("id", deckId);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).single();
  if (error || !data) throw new Error("Não foi possível carregar a imagem.");
  return data.image_source;
}

export function readImageGroup(
  owner: string,
  deckId: string,
  imageId: string | null,
  signal: AbortSignal,
) {
  return bounded(signal, 15_000, (request) =>
    readFlashcardPages<Flashcard>((offset, size) => {
      request.throwIfAborted();
      const query = supabase
        .from("flashcards")
        .select(CARD_FIELDS)
        .eq("user_id", owner)
        .eq("deck_id", deckId)
        .not("image_annotation", "is", null)
        .order("created_at")
        .order("id")
        .range(offset, offset + size - 1);
      return (imageId ? query.eq("image_id", imageId) : query.is("image_id", null))
        .abortSignal(request)
        .returns<Flashcard[]>();
    }, 100),
  );
}

async function verifyImage({ source, cards }: ImageDraft) {
  if (
    !isFlashcardImage(source) ||
    !cards.length ||
    cards.some((card) => !card.annotation || !card.back.trim())
  ) {
    throw new Error("Preencha a imagem e as respostas dos cartões.");
  }
  const image = new Image();
  image.src = source;
  await image.decode().catch(() => {
    throw new Error("Não foi possível abrir a imagem do baralho.");
  });
}

function imageCardsPayload(cards: CardDraft[]) {
  return cards.map(({ front, back, area, subject, tags, difficulty, annotation }) => ({
    front,
    back,
    area,
    subject,
    tags,
    difficulty,
    annotation,
  }));
}

// Serialize rapid reviews of the same card per account, without blocking other
// cards or the optimistic UI. Both online and offline share the same server SRS.
const reviewWrites = new Map<string, Promise<void>>();
const REVIEW_FIELDS = "next_due,interval_days,ease,reps,mastery,last_rating";

function persistReview(owner: string, event: ReviewEvent) {
  const key = `${owner}:${event.cardId}`;
  const previous = reviewWrites.get(key) ?? Promise.resolve();
  const task: Promise<void> = previous
    .catch(() => {})
    .then(async () => {
      const isOwner = () => accountId === owner && state.owner === owner;
      if (!isOwner()) return;
      let confirmed = false;
      try {
        const outcome = await sendReviewEvent(
          event,
          (e) =>
            supabase
              .rpc("sync_offline_flashcard_review", {
                p_event_id: e.id,
                p_card_id: e.cardId,
                p_rating: e.rating,
                p_reviewed_at: e.reviewedAt,
              })
              .abortSignal(AbortSignal.timeout(12_000)),
          isOwner,
        );
        confirmed = outcome === "applied" || outcome === "recorded" || outcome === "duplicate";
        if (outcome === "cancelled") return;
      } catch {
        if (isOwner())
          toast.error("Não foi possível confirmar a revisão. Confira a conexão e tente novamente.");
      }
      // Do not overwrite a newer optimistic review. Reconcile only the last write,
      // and fetch only the SRS fields (no media, deck scan or startup sync).
      if (!isOwner() || reviewWrites.get(key) !== task) return;
      try {
        const { data, error } = await supabase
          .from("flashcards")
          .select(REVIEW_FIELDS)
          .eq("id", event.cardId)
          .eq("user_id", owner)
          .maybeSingle();
        if (!isOwner() || reviewWrites.get(key) !== task) return;
        if (!error && data) {
          set({
            cards: state.cards.map((c) =>
              c.id === event.cardId
                ? {
                    ...c,
                    ...data,
                    mastery: data.mastery as Mastery,
                    last_rating: data.last_rating as Rating | null,
                  }
                : c,
            ),
          });
        } else if (!confirmed && !error && !data) {
          set({ cards: state.cards.filter((c) => c.id !== event.cardId) });
        }
      } catch {
        // A read failure does not invalidate a confirmed event; revalidation
        // of the current collection will restore the last committed state.
      }
    });
  reviewWrites.set(key, task);
  return task.finally(() => {
    if (reviewWrites.get(key) === task) reviewWrites.delete(key);
  });
}

export function useFlashcards(scope: Scope = "decks") {
  const [s, setS] = useState<State>(state);
  useEffect(() => {
    const sync = () => setS(state);
    listeners.add(sync);
    sync();
    return () => void listeners.delete(sync);
  }, []);
  const owner = useAccountCollection(scope);
  const visible = owner === s.owner && (scope === "decks" || scope === s.scope) ? s : emptyState;

  const createDeck = useCallback(
    async (d: {
      name: string;
      description?: string;
      area?: string;
      subject?: string;
      hierarchyPath?: string[];
    }) => {
      const owner = accountId;
      if (d.hierarchyPath?.length) {
        if (!owner) throw Error("Entre na conta para criar o baralho.");
        const id = crypto.randomUUID();
        const result = await supabase.rpc("prepare_flashcard_deck_path", {
          p_deck_id: id,
          p_name: d.name,
          p_area: d.area ?? "Geral",
          p_subject: d.subject ?? "Geral",
          p_path: d.hierarchyPath,
          p_description: d.description?.trim() || null,
        });
        if (result.error || result.data !== id)
          throw Error("Não foi possível criar o baralho hierárquico.");
        const saved = await supabase
          .from("flashcard_decks")
          .select("*,flashcard_deck_paths(path)")
          .eq("id", id)
          .eq("user_id", owner)
          .single();
        if (saved.error || !saved.data)
          throw Error("O baralho foi salvo, mas não foi possível carregá-lo.");
        const deck = deckFromRow(saved.data as DeckWithPath);
        if (owner === accountId) set({ decks: [deck, ...state.decks] });
        return deck;
      }
      const { data, error } = await supabase
        .from("flashcard_decks")
        .insert({
          name: d.name.trim(),
          description: d.description?.trim() || null,
          area: d.area?.trim() || "Geral",
          subject: d.subject?.trim() || "Geral",
        })
        .select()
        .single();
      if (error || !data) throw new Error("Não foi possível criar o baralho.");
      if (owner === accountId) set({ decks: [data as Deck, ...state.decks] });
      return data as Deck;
    },
    [],
  );

  const updateDeck = useCallback(
    async (
      id: string,
      values: Partial<Pick<Deck, "name" | "description" | "area" | "subject" | "is_public">>,
    ) => {
      const owner = accountId;
      const { error } = await supabase.from("flashcard_decks").update(values).eq("id", id);
      if (error) throw new Error("Não foi possível salvar o baralho.");
      if (owner !== accountId) return;
      set({ decks: state.decks.map((d) => (d.id === id ? { ...d, ...values } : d)) });
    },
    [],
  );

  const deleteDeck = useCallback(async (id: string) => {
    const owner = accountId;
    const { error } = await supabase.from("flashcard_decks").delete().eq("id", id);
    if (error) throw new Error("Não foi possível excluir o baralho.");
    if (owner !== accountId) return;
    set({
      decks: state.decks.filter((d) => d.id !== id),
      cards: state.cards.filter((c) => c.deck_id !== id),
      deckImages: state.deckImages.filter((image) => image.deck_id !== id),
    });
  }, []);

  const duplicateDeck = useCallback(async (id: string) => {
    const owner = accountId;
    const { data, error } = await supabase.rpc("fork_deck", { target_deck_id: id });
    if (error || !data) throw new Error("Não foi possível duplicar o baralho.");
    return cacheNewDeck(data, owner);
  }, []);

  const createImageDeck = useCallback(
    async (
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
    },
    [],
  );

  const appendDeckImage = useCallback(
    async (deckId: string, source: string, cards: CardDraft[], imageId: string) => {
      const owner = accountId;
      await verifyImage({ source, cards });
      if (owner !== accountId) throw new Error("A conta mudou durante o envio.");
      const { data: id, error } = await supabase.rpc("append_flashcard_deck_image", {
        p_deck_id: deckId,
        p_source: source,
        p_cards: imageCardsPayload(cards),
        p_image_id: imageId,
      });
      if (error || !id) throw new Error("Não foi possível adicionar a imagem ao baralho.");
      await cacheNewDeck(deckId, owner, true);
    },
    [],
  );

  const importDeckImages = useCallback(async (deckId: string | null, parsed: ParsedDeck) => {
    const owner = accountId;
    for (const image of parsed.images) await verifyImage(image);
    if (owner !== accountId) throw new Error("A conta mudou durante a importação.");
    const { data: id, error } = await supabase.rpc("import_flashcard_deck_images", {
      p_deck_id: deckId,
      p_name: parsed.deck,
      p_images: parsed.images.map(({ source, cards }) => ({
        source,
        cards: imageCardsPayload(cards),
      })),
      p_cards: parsed.cards.map(
        ({
          front,
          back,
          area,
          subject,
          tags,
          difficulty,
          front_images,
          back_images,
          image,
          image_side,
        }) => ({
          front,
          back,
          area,
          subject,
          tags,
          difficulty,
          front_images,
          back_images,
          image,
          image_side,
        }),
      ),
    });
    if (error || !id) throw new Error("Não foi possível importar as imagens do baralho.");
    return cacheNewDeck(id, owner, !!deckId);
  }, []);

  const addCards = useCallback(async (deckId: string, drafts: CardDraft[], origin = "manual") => {
    if (!drafts.length) return;
    const owner = accountId;
    const { data, error } = await supabase
      .from("flashcards")
      .insert(
        drafts.map((c) => ({
          deck_id: deckId,
          front: c.front,
          back: c.back,
          area: c.area,
          subject: c.subject,
          tags: c.tags,
          difficulty: c.difficulty,
          ...mediaFields(c),
          image: c.image ?? null,
          image_side: c.image_side ?? "back",
          origin,
        })),
      )
      .select();
    if (error || !data?.length)
      throw new Error("Não foi possível confirmar o salvamento dos cartões.");
    if (accountId !== owner) return;
    const confirmed = new Map((data as Flashcard[]).map((card) => [card.id, card]));
    set({
      cards: [...state.cards.filter((card) => !confirmed.has(card.id)), ...confirmed.values()],
    });
    if (data.length < drafts.length) await cacheNewDeck(deckId, owner, true);
  }, []);

  const updateCard = useCallback(
    async (
      id: string,
      values: Partial<
        Pick<
          Flashcard,
          | "front"
          | "back"
          | "area"
          | "subject"
          | "tags"
          | "difficulty"
          | "image"
          | "front_images"
          | "back_images"
          | "image_side"
          | "image_annotation"
        >
      >,
    ) => {
      const owner = accountId;
      const { data, error } = await supabase
        .from("flashcards")
        .update(values)
        .eq("id", id)
        .select("front_count,back_count,media_version")
        .single();
      if (error) throw new Error("Não foi possível salvar o cartão.");
      if (owner !== accountId) return;
      set({ cards: state.cards.map((c) => (c.id === id ? { ...c, ...values, ...data } : c)) });
    },
    [],
  );

  const deleteCard = useCallback(async (id: string) => {
    const owner = accountId;
    const { error } = await supabase.from("flashcards").delete().eq("id", id);
    if (error) throw new Error("Não foi possível excluir o cartão.");
    if (owner !== accountId) return;
    set({ cards: state.cards.filter((c) => c.id !== id) });
  }, []);

  const duplicateCard = useCallback(
    async (id: string) => {
      const c = state.cards.find((x) => x.id === id);
      if (!c) return;
      const owner = accountId;
      const media = c.image === undefined ? await readCardPhoto(c.id) : c;
      if (owner !== accountId) throw new Error("A conta mudou durante a duplicação.");
      await addCards(
        c.deck_id,
        [
          {
            front: c.front,
            back: c.back,
            area: c.area,
            subject: c.subject,
            tags: c.tags,
            difficulty: c.difficulty,
            ...mediaFields(media),
            image: media.image ?? null,
            image_side: c.image_side,
          },
        ],
        c.origin,
      );
    },
    [addCards],
  );

  /** Records a review: updates the card's SRS state and logs the review. */
  const reviewCard = useCallback(async (card: Flashcard, rating: Rating) => {
    const owner = accountId;
    if (!owner || state.owner !== owner) return;
    const now = Date.now();
    const event: ReviewEvent = {
      id: crypto.randomUUID(),
      cardId: card.id,
      rating,
      reviewedAt: new Date(now).toISOString(),
    };
    const current = state.cards.find((c) => c.id === card.id) ?? card;
    const cur = {
      intervalDays: current.interval_days,
      ease: current.ease,
      reps: current.reps,
      mastery: current.mastery,
    };
    const next = schedule(cur.mastery === "novo" ? NEW_SRS : cur, rating, now);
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
    trackWebWrite(persistReview(owner, event));
  }, []);

  return {
    ...visible,
    createDeck,
    createImageDeck,
    appendDeckImage,
    importDeckImages,
    updateDeck,
    deleteDeck,
    duplicateDeck,
    addCards,
    updateCard,
    deleteCard,
    duplicateCard,
    reviewCard,
  };
}
