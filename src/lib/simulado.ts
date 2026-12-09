import type { Question } from "./store";

const normalize = (label: string) => label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function filterSimuladoQuestions(
  questions: Question[], areas: string[], subjects: string[],
  institutions: string[] = [], years: string[] = [],
) {
  const subjectKeys = new Set(subjects.map(normalize));
  const institutionKeys = new Set(institutions.map(normalize));
  return questions.filter((q) => (
    (!areas.length || areas.includes(q.area)) &&
    (!subjectKeys.size || subjectKeys.has(normalize(q.subject))) &&
    (!institutionKeys.size || (!!q.banca && institutionKeys.has(normalize(q.banca)))) &&
    (!years.length || (q.ano != null && years.includes(String(q.ano))))
  ));
}

/** Picks up to count random questions from the eligible private pool. */
export function buildSimulado(
  qs: Question[], areas: string[], subjects: string[], count: number, rand = Math.random,
  institutions: string[] = [], years: string[] = [],
) {
  const a = filterSimuladoQuestions(qs, areas, subjects, institutions, years);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a.slice(0, Math.max(0, count));
}
