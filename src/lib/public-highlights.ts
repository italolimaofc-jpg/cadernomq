import { useMemo, useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  parseHighlightLists,
  readHighlightStorage,
  type HighlightLists,
} from "./highlight-storage";

const legacyKey = "public-highlights";
const legacyOwnerKey = "caderno:public-highlights:legacy-owner";
const accountKey = (userId: string) => `caderno:public-highlights:user:${userId}`;
const listenerEvent = "caderno:public-highlights";

function subscribe(listener: () => void) {
  window.addEventListener(listenerEvent, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(listenerEvent, listener);
    window.removeEventListener("storage", listener);
  };
}

function save(key: string, lists: HighlightLists) {
  window.localStorage.setItem(key, JSON.stringify(lists));
}

function notify() {
  window.dispatchEvent(new Event(listenerEvent));
}

function getLegacy() {
  return readHighlightStorage(legacyOwnerKey) ? null : readHighlightStorage(legacyKey);
}

export function usePublicHighlights(userId: string | undefined, offerLegacy = false) {
  const key = userId ? accountKey(userId) : null;
  const raw = useSyncExternalStore(
    subscribe,
    () => (key ? readHighlightStorage(key) : null),
    () => null,
  );
  const legacy = useSyncExternalStore(
    subscribe,
    () => (key && offerLegacy ? getLegacy() : null),
    () => null,
  );
  const highlights = useMemo(() => parseHighlightLists(raw), [raw]);
  const hasLegacy = useMemo(
    () => Object.values(parseHighlightLists(legacy)).some((list) => list.length),
    [legacy],
  );

  function setHighlights(id: string, list: string[]) {
    if (!key) return;
    try {
      const next = { ...parseHighlightLists(readHighlightStorage(key)), [id]: list };
      if (!list.length) delete next[id];
      save(key, next);
      notify();
    } catch {
      toast.error("Não foi possível salvar os grifos neste dispositivo.");
    }
  }

  function importLegacy() {
    if (!key || !userId) return;
    const previous = parseHighlightLists(getLegacy());
    if (!Object.values(previous).some((list) => list.length)) return;
    try {
      const current = parseHighlightLists(readHighlightStorage(key));
      for (const [id, list] of Object.entries(previous)) {
        current[id] = [...new Set([...list, ...(current[id] ?? [])])];
      }
      save(key, current);
      window.localStorage.setItem(legacyOwnerKey, userId);
      notify();
    } catch {
      toast.error("Não foi possível recuperar os grifos neste dispositivo.");
    }
  }

  return { highlights, setHighlights, hasLegacy, importLegacy };
}
