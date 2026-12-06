export type SummaryDraftFields = {
  title: string;
  area: string;
  subject: string;
  content: string;
  is_public: boolean;
};

export type SummaryDraft = {
  id: string;
  fields: SummaryDraftFields;
  savedId?: string | undefined;
};

export const summaryDraftKey = (userId: string) => `caderno-summary-draft:v1:${userId}`;
export const newSummaryDraftId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

function read(storage: Storage, key: string): SummaryDraft | null {
  const raw = storage.getItem(key);
  let value: unknown;
  try { value = JSON.parse(raw ?? "null"); } catch { return null; }
  if (!value || typeof value !== "object") return null;
  const draft = value as Partial<SummaryDraft>;
  const fields = draft.fields;
  if (typeof draft.id !== "string" || !draft.id || !fields || typeof fields !== "object"
    || typeof fields.title !== "string" || typeof fields.area !== "string"
    || typeof fields.subject !== "string" || typeof fields.content !== "string" || typeof fields.is_public !== "boolean") return null;
  return {
    id: draft.id,
    fields: { title: fields.title, area: fields.area, subject: fields.subject, content: fields.content, is_public: fields.is_public },
    savedId: typeof draft.savedId === "string" && draft.savedId ? draft.savedId : undefined,
  };
}

export function readSummaryDraft(userId: string | null | undefined): SummaryDraft | null {
  if (!userId || typeof window === "undefined") return null;
  try { return read(window.localStorage, summaryDraftKey(userId)); } catch { return null; }
}

export function writeSummaryDraft(userId: string, draft: SummaryDraft): boolean {
  try {
    const storage = window.localStorage;
    const key = summaryDraftKey(userId);
    const current = read(storage, key);
    // A different document opened in another tab must not replace this account's draft.
    if (current && current.id !== draft.id) return false;
    const serialized = JSON.stringify(draft);
    if (storage.getItem(key) !== serialized) storage.setItem(key, serialized);
    return true;
  } catch { return false; }
}

export function discardSummaryDraft(userId: string, id: string): boolean {
  try {
    const storage = window.localStorage;
    const key = summaryDraftKey(userId);
    const current = read(storage, key);
    if (current && current.id !== id) return false;
    if (current) storage.removeItem(key);
    return true;
  } catch { return false; }
}
