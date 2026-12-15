import {
  parseHighlightLists,
  readHighlightStorage,
  type HighlightLists,
} from "./highlight-storage";

const queueKey = (userId: string) => `caderno:private-highlights:pending:${userId}`;
const memory = new Map<string, HighlightLists>();
const flushing = new Set<string>();

export function pendingPrivateHighlights(userId: string): HighlightLists {
  return memory.get(userId) ?? parseHighlightLists(readHighlightStorage(queueKey(userId)));
}

function storePending(userId: string, lists: HighlightLists) {
  memory.set(userId, lists);
  try {
    if (Object.keys(lists).length)
      window.localStorage.setItem(queueKey(userId), JSON.stringify(lists));
    else window.localStorage.removeItem(queueKey(userId));
    memory.delete(userId);
  } catch {
    // Continue using the in-memory queue if storage is unavailable.
  }
}

export function enqueuePrivateHighlights(userId: string, id: string, list: string[]) {
  storePending(userId, { ...pendingPrivateHighlights(userId), [id]: list });
}

export async function flushPrivateHighlights(
  userId: string,
  isCurrent: () => boolean,
  write: (id: string, list: string[]) => Promise<void>,
) {
  if (flushing.has(userId)) return;
  flushing.add(userId);
  const failed = new Map<string, string>();
  try {
    while (isCurrent() && navigator.onLine) {
      const item = Object.entries(pendingPrivateHighlights(userId)).find(
        ([id, list]) => failed.get(id) !== JSON.stringify(list),
      );
      if (!item) return;
      const [id, list] = item;
      const payload = JSON.stringify(list);
      try {
        await write(id, list);
        if (!isCurrent()) return;
        const next = { ...pendingPrivateHighlights(userId) };
        // A later edit may have replaced this payload while the request was in flight.
        if (JSON.stringify(next[id]) === payload) {
          delete next[id];
          storePending(userId, next);
        }
      } catch {
        failed.set(id, payload);
      }
    }
  } finally {
    flushing.delete(userId);
  }
}
