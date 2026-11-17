import { DIFFICULTIES, QTYPES, questionType, type Attempt, type Question } from "./store";

export type Status = "Todas" | "Respondidas" | "Não respondidas";
export const STATUSES: Status[] = ["Todas", "Respondidas", "Não respondidas"];

export type Filters = { area: string; types: string[]; subjects: string[]; status: Status };

/** All filters combine with AND; multi-value filters use OR inside themselves. */
export function filterQuestions(qs: Question[], attempts: Record<string, Attempt>, f: Filters) {
  return qs.filter((q) =>
    (f.area === "Todos" || q.area === f.area) &&
    (!f.types.length || f.types.includes(questionType(q))) &&
    (!f.subjects.length || f.subjects.some((x) => nk(x) === nk(q.subject))) &&
    (f.status === "Todas" || (f.status === "Respondidas") === !!attempts[q.id]),
  );
}

export const SORTS = {
  padrao: "Padrão",
  "dif-asc": "Dificuldade (Fácil → Difícil)",
  "dif-desc": "Dificuldade (Difícil → Fácil)",
  tipo: "Tipo de questão",
  "nao-resp": "Não respondidas primeiro",
  resp: "Respondidas primeiro",
  area: "Área",
  assunto: "Assunto",
} as const;
export type Sort = keyof typeof SORTS;

const diffRank = (q: Question) => { const i = DIFFICULTIES.indexOf((q.difficulty ?? "") as never); return i < 0 ? 99 : i; };

export function sortQuestions(qs: Question[], attempts: Record<string, Attempt>, sort: Sort) {
  if (sort === "padrao") return qs;
  const key: (q: Question) => number | string = {
    "dif-asc": diffRank,
    "dif-desc": (q: Question) => (diffRank(q) === 99 ? 99 : -diffRank(q)),
    tipo: (q: Question) => QTYPES.indexOf(questionType(q)),
    "nao-resp": (q: Question) => (attempts[q.id] ? 1 : 0),
    resp: (q: Question) => (attempts[q.id] ? 0 : 1),
    area: (q: Question) => q.area,
    assunto: (q: Question) => q.subject,
  }[sort];
  return [...qs].sort((a, b) => { const x = key(a), y = key(b); return typeof x === "string" ? x.localeCompare(y as string) : x - (y as number); });
}

export function taxonomy(qs: Question[]) {
  const byArea: Record<string, string[]> = {};
  qs.forEach((q) => { const l = (byArea[q.area] ??= []); if (!l.includes(q.subject)) l.push(q.subject); });
  Object.values(byArea).forEach((l) => l.sort());
  return { areas: Object.keys(byArea).sort(), assuntos: [...new Set(qs.map((q) => q.subject))].sort(), assuntosPorArea: byArea };
}

const nk = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
