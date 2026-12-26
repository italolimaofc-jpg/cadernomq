export type PlannedExam = { id: string; name: string; date: string; owner?: string };
export type PanelPlan = { q: number; made: number; studied: number; target: string; exam: string; planned: string[]; exams: PlannedExam[] };
export type TopicItem = { id: string; text: string; done: boolean };
export const PANEL_PLAN_KEY = "painel-plan";
export const PANEL_PLAN_EVENT = "caderno:panel-plan";
export const CHECKLIST_EVENT = "caderno:exam-checklist";
export const PLAN_DEFAULT: PanelPlan = { q: 30, made: 10, studied: 20, target: "", exam: "", planned: [], exams: [] };
const MAX_TOPICS = 200;
const MAX_CHARS = 140;
const trimSpaces = (s: string) => s.trim().replace(/\s+/g, " ");
const topicKey = (text: string) => text.normalize("NFKC").toLocaleLowerCase("pt-BR");
export const checklistStorageKey = (owner: string, exam: string) => `caderno:exam-checklist:${owner}:${exam}`;

type StorageRead = Pick<Storage, "getItem">;
export function readPanelPlan(storage: StorageRead): PanelPlan {
  const data: Partial<PanelPlan> = JSON.parse(storage.getItem(PANEL_PLAN_KEY) ?? "{}") ?? {};
  const cfg = { ...PLAN_DEFAULT, ...data };
  const exams = (Array.isArray(cfg.exams) ? cfg.exams : []).filter((e): e is PlannedExam =>
    !!e && typeof e.id === "string" && typeof e.name === "string" && typeof e.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.date));
  return { ...cfg, planned: Array.isArray(cfg.planned) ? cfg.planned : [], exams: exams.length || !cfg.exam || !/^\d{4}-\d{2}-\d{2}$/.test(cfg.exam)
    ? exams
    : [{ id: "e0", name: cfg.target || "Prova", date: cfg.exam }] };
}
export function updatePanelPlan(change: (current: PanelPlan) => Partial<PanelPlan>) {
  const current = readPanelPlan(localStorage);
  const next = { ...current, ...change(current) };
  localStorage.setItem(PANEL_PLAN_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(PANEL_PLAN_EVENT));
  return next;
}
export function readChecklist(storage: StorageRead, owner: string, exam: string): TopicItem[] {
  const data = JSON.parse(storage.getItem(checklistStorageKey(owner, exam)) ?? "[]");
  if (!Array.isArray(data)) return [];
  return data.filter((item) => item && typeof item.id === "string" && typeof item.text === "string" && typeof item.done === "boolean").slice(0, MAX_TOPICS);
}
export function addChecklistTopics(items: TopicItem[], raw: string, id: () => string): TopicItem[] {
  const used = new Set(items.map((item) => topicKey(item.text)));
  const result = [...items];
  for (const line of raw.split(/\r?\n/)) {
    const text = trimSpaces(line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""));
    if (!text || used.has(topicKey(text))) continue;
    if (text.length > MAX_CHARS) throw Error("Use até 140 caracteres por assunto.");
    if (result.length >= MAX_TOPICS) throw Error("Use até 200 assuntos por prova.");
    used.add(topicKey(text));
    result.push({ id: id(), text, done: false });
  }
  return result;
}
export function addPlannedExam(owner: string, name: string, date: string) {
  const clean = trimSpaces(name);
  if (!clean || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Preencha o nome e a data da prova.");
  const id = crypto.randomUUID();
  updatePanelPlan((cfg) => {
    if (cfg.exams.some((e) => (!e.owner || e.owner === owner) && e.date === date && topicKey(e.name) === topicKey(clean))) {
      throw Error("Já existe uma prova com esse nome e data.");
    }
    return { exams: [...cfg.exams, { id, name: clean, date, owner }], exam: "", target: "" };
  });
  return id;
}

export function addTopicToChecklist(owner: string, examId: string, topic: string) {
  if (!readPanelPlan(localStorage).exams.some(e => e.id === examId && (!e.owner || e.owner === owner))) throw Error("Escolha uma prova válida do seu planejamento.");
  const previous = readChecklist(localStorage,owner,examId);
  const next = addChecklistTopics(previous,topic,()=>crypto.randomUUID());
  if (next.length===previous.length) return false;
  const key=checklistStorageKey(owner,examId);
  localStorage.setItem(key,JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(CHECKLIST_EVENT,{detail:key}));
  return true;
}