import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import type { Deck, Flashcard } from "@/lib/flashcards";

const OFFLINE_FLASHCARDS_URL = "/flashcards-offline/index.html";
const STORE_PATH = "/flashcards-offline/store.js";
export const WORKER_PATH = "/flashcards-offline-sw.js";
const SHELL_CACHE = "caderno-flashcards-shell-v9";
const LOCAL_OWNER_KEY = "caderno.flashcards.offline.active";
const MAX_DECK_CHARS = 64 * 1024 * 1024;

export function usePrepareCadernoOffline() {
  useEffect(() => {
    const prepare = () => {
      if (navigator.onLine) void prepareShell().catch(() => {});
    };
    // The explicit offline download still calls prepareShell immediately.
    // Background installation should not compete with initial page assets.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        prepare();
      }, 1000);
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    window.addEventListener("online", schedule);
    return () => {
      window.removeEventListener("load", schedule);
      window.removeEventListener("online", schedule);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);
}

type Review = {
  id: string;
  owner: string;
  at: number;
  cardId: string;
  rating: "sei" | "dificil" | "nao_sei";
};
type OfflineStore = {
  activeOwner: () => string | null;
  saveDeck: (record: {
    owner: string;
    id: string;
    name: string;
    images: Record<string, string>;
    groupSources: Record<string, string>;
    cards: unknown[];
  }) => Promise<unknown>;
  listReviews: (owner: string) => Promise<Review[]>;
  removeReview: (owner: string, id: string) => Promise<unknown>;
};

async function store(): Promise<OfflineStore> {
  return import(/* @vite-ignore */ new URL(STORE_PATH, window.location.origin).href);
}

let preparingShell: Promise<void> | undefined;
function prepareShell() {
  return (preparingShell ??= installShell().finally(() => {
    preparingShell = undefined;
  }));
}

async function installShell() {
  if (!("serviceWorker" in navigator) || !("caches" in window) || !window.indexedDB) {
    throw new Error(
      "O modo offline não está disponível nesta versão do navegador ou do aplicativo.",
    );
  }
  const existing = await navigator.serviceWorker.getRegistration("/");
  const isOurWorker = (registration?: ServiceWorkerRegistration) =>
    [registration?.active, registration?.waiting, registration?.installing].some(
      (worker) => worker && new URL(worker.scriptURL).pathname === WORKER_PATH,
    );
  const cached = () => caches.match(OFFLINE_FLASHCARDS_URL, { cacheName: SHELL_CACHE });
  if (isOurWorker(existing) && existing?.active?.state === "activated" && (await cached())) return;

  const reg =
    existing && isOurWorker(existing)
      ? existing
      : await navigator.serviceWorker.register(WORKER_PATH, {
          scope: "/",
          updateViaCache: "none",
        });
  if (!reg.installing && !reg.waiting) void reg.update().catch(() => {});
  const deadline = Date.now() + 18_000;
  while (Date.now() < deadline) {
    if (
      reg.active?.state === "activated" &&
      new URL(reg.active.scriptURL).pathname === WORKER_PATH &&
      (await cached())
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("Não foi possível preparar o modo offline. Tente novamente com internet.");
}

const DATA_IMAGE = /^data:image\/(png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/;
const IMAGE_TYPE = /^image\/(png|jpeg|webp|gif|avif)$/;

export async function media(source: string) {
  let blocked: string | undefined;
  const onPolicyViolation = (event: SecurityPolicyViolationEvent) => {
    if (event.disposition === "enforce") {
      if (event.effectiveDirective === "img-src" && event.blockedURI.startsWith("data"))
        blocked = "CSP img-src";
      if (event.effectiveDirective === "connect-src" && source.startsWith(event.blockedURI))
        blocked = "CSP connect-src";
    }
  };
  document.addEventListener("securitypolicyviolation", onPolicyViolation);
  try {
    let local = source;
    if (!DATA_IMAGE.test(source)) {
      const url = new URL(source, location.origin);
      if (url.protocol !== "https:" && url.origin !== location.origin)
        throw new Error("endereço de imagem inválido");
      const response = await fetch(url, {
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      }).catch(() => {
        throw new Error("falha de rede, CORS ou política do navegador");
      });
      if (!response.ok) throw new Error("erro HTTP " + response.status);
      const blob = await response.blob();
      if (!IMAGE_TYPE.test(blob.type)) throw new Error("formato de imagem incompatível");
      if (blob.size > 10 * 1024 * 1024) throw new Error("imagem maior que 10 MB");
      local = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("erro ao copiar a imagem"));
        reader.readAsDataURL(blob);
      });
    }
    const preview = new Image();
    preview.src = local;
    await preview.decode().catch(() => {
      throw new Error("a imagem local não pôde ser decodificada");
    });
    if (!preview.naturalWidth || !preview.naturalHeight)
      throw new Error("imagem local sem dimensões");
    return local;
  } catch (error) {
    // Allow the asynchronous policy violation event to arrive before reporting.
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (blocked) throw new Error(blocked);
    throw error;
  } finally {
    document.removeEventListener("securitypolicyviolation", onPolicyViolation);
  }
}

export async function downloadOfflineDeck(deck: Deck, cards: Flashcard[]) {
  if (!navigator.onLine) throw new Error("Conecte-se para baixar o baralho.");
  if (!cards.length) throw new Error("Adicione cartões antes de baixar este baralho.");
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) throw new Error("Entre no Caderno para baixar o baralho.");
  const owned = await supabase
    .from("flashcard_decks")
    .select("id")
    .eq("id", deck.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (owned.error || !owned.data) throw new Error("Baixe apenas baralhos da sua conta.");
  const cache = await store();
  if (Capacitor.getPlatform() === "android") {
    const entry = await fetch("/_caderno_native_offline/index.html", {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(3000),
    }).catch(() => null);
    if (entry?.headers.get("X-Caderno-Offline") !== "bundled-v1") await prepareShell();
  } else {
    await prepareShell();
  }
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
    if (length > MAX_DECK_CHARS)
      throw new Error("Este baralho é grande demais para baixar no aparelho.");
    images[key] = content;
    seen.set(source, key);
    return key;
  };
  const failures: string[] = [];
  const missingGroups = new Set<string>();
  const result = [];
  for (const card of cards) {
    let group: string | null = null;
    let image: string | null = null;
    if (card.image_annotation) {
      const id = card.image_id ?? "original";
      if (!Object.hasOwn(groupSources, id)) {
        if (!missingGroups.has(id)) {
          try {
            const source = card.image_id
              ? await (await import("@/lib/flashcards")).getFlashcardImage(deck.id, card.image_id)
              : deck.image_source;
            if (!source) throw new Error("imagem indisponível no servidor");
            groupSources[id] = await add(id, source);
          } catch (error) {
            missingGroups.add(id);
            failures.push(
              "Imagem anotada de “" +
                card.back.slice(0, 60) +
                "”: " +
                (error instanceof Error ? error.message : "falha ao baixar"),
            );
          }
        }
      }
      group = id;
    } else if (card.image) {
      try {
        image = await add("card-" + card.id, card.image);
      } catch (error) {
        failures.push(
          "Imagem do cartão “" +
            card.front.slice(0, 60) +
            "” (" +
            (card.image_side === "front" ? "frente" : "verso") +
            "): " +
            (error instanceof Error ? error.message : "falha ao baixar"),
        );
      }
    }
    const copy = async (side: string, urls: string[] = []) => {
      const keys: string[] = [];
      for (const url of urls) keys.push(await add(card.id + "-" + side + "-" + keys.length, url));
      return keys;
    };
    result.push({
      front_images: await copy("front", card.front_images),
      back_images: await copy("back", card.back_images),
      id: card.id,
      front: card.front,
      back: card.back,
      image,
      imageSide: card.image_side,
      group,
      annotation: card.image_annotation ?? null,
    });
  }
  if (failures.length) throw new Error(failures.join("\n"));
  // Do not expose a finished download after switching or signing out during media fetch.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session?.user.id !== user.id || cache.activeOwner() !== user.id)
    throw new Error("A conta mudou. Baixe o baralho de novo.");
  await cache.saveDeck({
    owner: user.id,
    id: deck.id,
    name: deck.name,
    images,
    groupSources,
    cards: result,
  });
  window.dispatchEvent(new Event("caderno:offline-download"));
  void navigator.storage?.persist?.().catch(() => {});
}

export function hideOfflineFlashcards() {
  setOfflineFlashcardOwner(null);
}

export function readOfflineFlashcardOwner() {
  try {
    return localStorage.getItem(LOCAL_OWNER_KEY);
  } catch {
    return null;
  }
}

export function setOfflineFlashcardOwner(owner: string | null) {
  try {
    if (localStorage.getItem(LOCAL_OWNER_KEY) === owner) return;
    if (owner) localStorage.setItem(LOCAL_OWNER_KEY, owner);
    else localStorage.removeItem(LOCAL_OWNER_KEY);
    window.dispatchEvent(new Event("caderno:offline-owner"));
  } catch {
    /* Storage unavailable. */
  }
}

export const OFFLINE_SYNC_RETRY = "caderno:offline-sync-retry";
export const OFFLINE_SYNC_STATUS = "caderno:offline-sync-status";
export type OfflineSyncStatus = { owner: string; pending: number; synced: number; retry: boolean };

const busyOwners = new Set<string>();
export async function syncOfflineFlashcardQueue(
  owner: string,
  cache: OfflineStore,
): Promise<OfflineSyncStatus | null> {
  if (!navigator.onLine || cache.activeOwner() !== owner || busyOwners.has(owner)) return null;
  busyOwners.add(owner);
  let synced = 0;
  let retry = false;
  try {
    const queue = await cache.listReviews(owner);
    if (!queue.length) return { owner, pending: 0, synced: 0, retry: false };

    try {
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();
      if (error || user?.id !== owner) {
        return { owner, pending: queue.length, synced: 0, retry: !!error };
      }
      for (const event of queue) {
        if (cache.activeOwner() !== owner || !navigator.onLine) break;
        const { data, error } = await supabase
          .rpc("sync_offline_flashcard_review", {
            p_event_id: event.id,
            p_card_id: event.cardId,
            p_rating: event.rating,
            p_reviewed_at: new Date(event.at).toISOString(),
          })
          .abortSignal(AbortSignal.timeout(12_000));
        if (error) {
          retry = true;
          break;
        }
        if (data === "applied" || data === "duplicate" || data === "recorded") {
          await cache.removeReview(owner, event.id);
          synced++;
        } else if (data !== "missing") {
          retry = true;
          break;
        }
        // Removed cards stay in the queue but do not hold up other cards.
      }
    } catch {
      retry = true;
    }

    const remaining = await cache.listReviews(owner);
    if (synced && cache.activeOwner() === owner) {
      void import("@/lib/flashcards")
        .then(({ refreshFlashcards }) => refreshFlashcards())
        .catch(() => {});
    }
    return { owner, pending: remaining.length, synced, retry: retry && remaining.length > 0 };
  } finally {
    busyOwners.delete(owner);
  }
}

export function useOfflineFlashcardSync(
  ready: boolean,
  owner: string | null,
  report: (count: number) => void,
) {
  useEffect(() => {
    if (!ready || !owner) return;
    let stopped = false;
    let running = false;
    let requested = false;
    let attempts = 0;
    let timer: number | undefined;
    const clear = () => window.clearTimeout(timer);
    const run = async () => {
      if (stopped || !navigator.onLine || document.hidden || !window.indexedDB) return;
      if (running) {
        requested = true;
        return;
      }
      running = true;
      clear();
      let retry = false;
      try {
        const cache = await store();
        if (stopped) return;
        const result = await syncOfflineFlashcardQueue(owner, cache);
        if (stopped || cache.activeOwner() !== owner || !result) return;
        retry = result.retry;
        window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_STATUS, { detail: result }));
        if (result.pending && !result.retry) report(result.pending);
      } catch {
        retry = true;
      } finally {
        running = false;
        if (!stopped && requested) {
          requested = false;
          timer = window.setTimeout(launch, 0);
        } else if (!stopped && retry && navigator.onLine && !document.hidden) {
          timer = window.setTimeout(launch, Math.min(60_000, 5_000 * 3 ** attempts));
          attempts = Math.min(4, attempts + 1);
        } else {
          attempts = 0;
        }
      }
    };
    const launch = () => {
      void run();
    };
    const onReady = () => {
      attempts = 0;
      launch();
    };
    launch();
    for (const event of [
      "online",
      "focus",
      "pageshow",
      "caderno:offline-review",
      "caderno:offline-owner",
      OFFLINE_SYNC_RETRY,
    ]) {
      window.addEventListener(event, onReady);
    }
    document.addEventListener("visibilitychange", onReady);
    return () => {
      stopped = true;
      clear();
      for (const event of [
        "online",
        "focus",
        "pageshow",
        "caderno:offline-review",
        "caderno:offline-owner",
        OFFLINE_SYNC_RETRY,
      ]) {
        window.removeEventListener(event, onReady);
      }
      document.removeEventListener("visibilitychange", onReady);
    };
  }, [ready, owner, report]);
}
