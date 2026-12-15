export type HighlightLists = Record<string, string[]>;

export function readHighlightStorage(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function parseHighlightLists(raw: string | null): HighlightLists {
  if (!raw) return {};
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(
      Object.entries(data).filter(
        ([, list]) => Array.isArray(list) && list.every((value) => typeof value === "string"),
      ),
    );
  } catch {
    return {};
  }
}
