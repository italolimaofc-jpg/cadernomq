import { useCallback, useSyncExternalStore } from "react";

export type NotebookBank = "public" | "private";
export type NotebookQuestionRef = { bank: NotebookBank; questionId: string };
export type Notebook = { id: string; name: string; questions: NotebookQuestionRef[] };

export const DEFAULT_NOTEBOOK_ID = "saved";
const defaultNotebook: Notebook = { id: DEFAULT_NOTEBOOK_ID, name: "Questões salvas", questions: [] };
const empty: Notebook[] = [defaultNotebook];
const prefix = "cadernomq:notebooks:v1:";
const listeners = new Set<() => void>();
const snapshots = new Map<string, { raw: string | null; notebooks: Notebook[] }>();

export function sameNotebookQuestion(a: NotebookQuestionRef, b: NotebookQuestionRef) {
  return a.bank === b.bank && a.questionId === b.questionId;
}

export function notebookName(value: string) {
  return value.trim().replace(/\s+/g, " ").slice(0, 60);
}

export function readNotebooks(raw: string | null): Notebook[] {
  if (raw === null) return empty;
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return empty;
    const ids = new Set<string>();
    const notebooks: Notebook[] = [];
    for (const notebook of data) {
      if (!notebook || typeof notebook.id !== "string" || !notebook.id || ids.has(notebook.id) ||
        typeof notebook.name !== "string" || !notebookName(notebook.name) || !Array.isArray(notebook.questions)) continue;
      ids.add(notebook.id);
      const keys = new Set<string>();
      const questions: NotebookQuestionRef[] = [];
      for (const ref of notebook.questions) {
        if (!ref || (ref.bank !== "public" && ref.bank !== "private") ||
          typeof ref.questionId !== "string" || !ref.questionId.trim()) continue;
        const key = ref.bank + ":" + ref.questionId;
        if (keys.has(key)) continue;
        keys.add(key);
        questions.push({ bank: ref.bank, questionId: ref.questionId });
      }
      notebooks.push({ id: notebook.id, name: notebookName(notebook.name), questions });
    }
    return ids.has(DEFAULT_NOTEBOOK_ID) ? notebooks : [defaultNotebook, ...notebooks];
  } catch {
    return empty;
  }
}

function readAccount(userId: string) {
  try {
    const raw = window.localStorage.getItem(prefix + userId);
    const cached = snapshots.get(userId);
    if (cached?.raw === raw) return cached.notebooks;
    const notebooks = readNotebooks(raw);
    snapshots.set(userId, { raw, notebooks });
    return notebooks;
  } catch {
    return empty;
  }
}

export function updateNotebooks(userId: string, update: (notebooks: Notebook[]) => Notebook[]) {
  if (!userId) throw new Error("Entre na sua conta para usar o Caderno.");
  const next = update(readAccount(userId));
  const raw = JSON.stringify(next);
  try {
    window.localStorage.setItem(prefix + userId, raw);
  } catch {
    throw new Error("Não foi possível salvar neste navegador.");
  }
  snapshots.set(userId, { raw, notebooks: next });
  listeners.forEach(listener => listener());
  return next;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const fromOtherTab = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(prefix)) listener();
  };
  window.addEventListener("storage", fromOtherTab);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", fromOtherTab);
  };
}

export function useNotebooks(userId?: string) {
  const get = useCallback(() => userId ? readAccount(userId) : empty, [userId]);
  return useSyncExternalStore(subscribe, get, () => empty);
}

function validateName(notebooks: Notebook[], value: string, exclude?: string) {
  const name = notebookName(value);
  if (!name) throw new Error("Informe um nome para o caderno.");
  if (notebooks.some(item => item.id !== exclude && item.name.localeCompare(name, "pt-BR", { sensitivity: "base" }) === 0)) {
    throw new Error("Já existe um caderno com esse nome.");
  }
  return name;
}

export function createNotebook(userId: string, value: string, question?: NotebookQuestionRef) {
  const id = crypto.randomUUID();
  updateNotebooks(userId, notebooks => [...notebooks, {
    id, name: validateName(notebooks, value), questions: question ? [question] : [],
  }]);
  return id;
}

export function renameNotebook(userId: string, id: string, value: string) {
  updateNotebooks(userId, items => items.map(item => item.id === id ? { ...item, name: validateName(items, value, id) } : item));
}

export function deleteNotebook(userId: string, id: string) {
  if (id === DEFAULT_NOTEBOOK_ID) return;
  updateNotebooks(userId, items => items.filter(item => item.id !== id));
}

export function setNotebookQuestion(userId: string, id: string, ref: NotebookQuestionRef, saved: boolean) {
  return updateNotebooks(userId, items => items.map(item => {
    if (item.id !== id) return item;
    const has = item.questions.some(q => sameNotebookQuestion(q, ref));
    if (has === saved) return item;
    return { ...item, questions: saved ? [...item.questions, ref] : item.questions.filter(q => !sameNotebookQuestion(q, ref)) };
  }));
}
