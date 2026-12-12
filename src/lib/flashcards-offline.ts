import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getFlashcardImage, refreshFlashcards, type Deck, type Flashcard } from "@/lib/flashcards";

export const OFFLINE_FLASHCARDS_URL = "/flashcards-offline/index.html";
const STORE_PATH = "/flashcards-offline/store.js";
const WORKER_PATH = "/flashcards-offline-sw.js";
const LOCAL_OWNER_KEY = "caderno.flashcards.offline.active";
const MAX_DECK_CHARS = 64 * 1024 * 1024;

type Review = { id: string; owner: string; at: number; cardId: string; rating: "sei" | "dificil" | "nao_sei" };
type OfflineStore = {
  activeOwner: () => string | null;
  setActiveOwner: (owner: string | null) => void;
  saveDeck: (record: { owner: string; id: string; name: string; images: Record<string, string>; groupSources: Record<string, string>; cards: unknown[] }) => Promise<unknown>;
  listReviews: (owner: string) => Promise<Review[]>;
  removeReview: (owner: string, id: string) => Promise<unknown>;
};

async function store(): Promise<OfflineStore> {
  return import(/* @vite-ignore */ STORE_PATH);
}

async function prepareShell() {
  if (!("serviceWorker" in navigator) || !("caches" in window) || !window.indexedDB) {
    throw new Error("O modo offline não está disponível nesta versão do navegador ou do aplicativo.");
  }
  const reg = await navigator.serviceWorker.register(WORKER_PATH, { scope: "/" });
  const deadline = Date.now() + 18_000;
  while (Date.now() < deadline) {
    if (reg.active?.state === "activated" && new URL(reg.active.scriptURL).pathname === WORKER_PATH &&
        await caches.match(OFFLINE_FLASHCARDS_URL)) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("Não foi possível preparar o modo offline. Tente novamente com internet.");
}

async function media(source: string) {
  if (/^data:image\/(png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/.test(source)) return source;
  const url = new URL(source, location.origin);
  if (url.protocol !== "https:" && url.origin !== location.origin) throw new Error("Imagem não disponível para baixar.");
  const res = await fetch(url, { credentials: "omit" });
  const blob = await res.blob();
  if (!res.ok || !/^image\/(png|jpeg|webp|gif|avif)$/.test(blob.type) || blob.size > 10 * 1024 * 1024) {
    throw new Error("Não foi possível baixar uma imagem deste baralho.");
  }
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Não foi possível copiar a imagem."));
    reader.readAsDataURL(blob);
  });
}

export async function downloadOfflineDeck(deck: Deck, cards: Flashcard[]) {
  if (!navigator.onLine) throw new Error("Conecte-se para baixar o baralho.");
  if (!cards.length) throw new Error("Adicione cartões antes de baixar este baralho.");
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("Entre no Caderno para baixar o baralho.");
  const owned = await supabase.from("flashcard_decks").select("id").eq("id", deck.id).eq("user_id", user.id).maybeSingle();
  if (owned.error || !owned.data) throw new Error("Baixe apenas baralhos da sua conta.");
  const cache = await store();
  await prepareShell();
  const images: Record<string, string> = {};
  const groupSources: Record<string, string> = {};
  const seen = new Map<string, string>();
  let length = 0;
  const add = async (key: string, source: string) => {
    if (Object.hasOwn(images, key)) return key;
    const previousKey = seen.get(source);
    if (previousKey) return previousKey;
    const content = await media(source);
    length += content.length;
    if (length > MAX_DECK_CHARS) throw new Error("Este baralho é grande demais para baixar no aparelho.");
    images[key] = content;
    seen.set(source, key);
    return key;
  };
  const result = [];
  for (const card of cards) {
    let group: string | null = null;
    let image: string | null = null;
    if (card.image_annotation) {
      const id = card.image_id ?? "original";
      if (!Object.hasOwn(groupSources, id)) {
        const source = card.image_id ? await getFlashcardImage(deck.id, card.image_id) : deck.image_source;
        if (!source) throw new Error("Uma imagem anotada não está disponível.");
        groupSources[id] = await add(id, source);
      }
      group = id;
    } else if (card.image) {
      image = await add("card-" + card.id, card.image);
    }
    result.push({ id: card.id, front: card.front, back: card.back, image, imageSide: card.image_side,
      group, annotation: card.image_annotation ?? null });
  }
  // Do not expose a finished download after switching or signing out during media fetch.
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user.id !== user.id) throw new Error("A conta mudou. Baixe o baralho de novo.");
  await cache.saveDeck({ owner: user.id, id: deck.id, name: deck.name, images, groupSources, cards: result });
  const { data: live } = await supabase.auth.getSession();
  if (live.session?.user.id !== user.id) throw new Error("A conta mudou durante o download.");
  cache.setActiveOwner(user.id);
  void navigator.storage?.persist?.().catch(() => {});
}

export function hideOfflineFlashcards() {
  try { localStorage.removeItem(LOCAL_OWNER_KEY); } catch { /* Storage unavailable. */ }
}

const busyOwners = new Set<string>();
async function sync(owner: string, cache: OfflineStore, report: (pending: number) => void) {
  if (!navigator.onLine || cache.activeOwner() !== owner || busyOwners.has(owner)) return;
  busyOwners.add(owner);
  let changed = false;
  try {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || user?.id !== owner) return;
    const queue = await cache.listReviews(owner);
    for (const event of queue) {
      if (cache.activeOwner() !== owner || !navigator.onLine) break;
      const { data, error } = await supabase.rpc("sync_offline_flashcard_review", {
        p_event_id: event.id, p_card_id: event.cardId, p_rating: event.rating, p_reviewed_at: new Date(event.at).toISOString(),
      });
      if (error) break;
      if (data === "applied" || data === "duplicate" || data === "recorded") {
        await cache.removeReview(owner, event.id);
        changed = true;
      }
      // If a card was removed online, keep that event locally and continue with the others.
    }
    if (changed && cache.activeOwner() === owner) await refreshFlashcards();
    const remaining = await cache.listReviews(owner);
    if (remaining.length && cache.activeOwner() === owner) report(remaining.length);
  } finally {
    busyOwners.delete(owner);
  }
}

export function useOfflineFlashcardSync(ready: boolean, owner: string | null, report: (count: number) => void) {
  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    const run = async () => {
      const previous = localStorage.getItem(LOCAL_OWNER_KEY);
      if (!owner) { localStorage.removeItem(LOCAL_OWNER_KEY); return; }
      if (previous && previous !== owner) localStorage.removeItem(LOCAL_OWNER_KEY);
      // Check only if this account has an existing offline installation.
      if (!("caches" in window) || !(await caches.match(OFFLINE_FLASHCARDS_URL)) || stopped) return;
      const cache = await store();
      if (stopped) return;
      cache.setActiveOwner(owner);
      await sync(owner, cache, (pending) => { if (!stopped) report(pending); });
    };
    const onReady = () => { void run().catch(() => {}); };
    onReady();
    window.addEventListener("online", onReady);
    window.addEventListener("focus", onReady);
    return () => {
      stopped = true;
      window.removeEventListener("online", onReady);
      window.removeEventListener("focus", onReady);
    };
  }, [ready, owner, report]);
}
