import type { Question } from "./store";

/** Picks up to `count` random questions from the user's bank matching any chosen area/subject (empty = all). */
export function buildSimulado(qs: Question[], areas: string[], subjects: string[], count: number, rand = Math.random) {
  const pool = qs.filter((q) => (!areas.length || areas.includes(q.area)) && (!subjects.length || subjects.some((x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim() === q.subject.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim())));
  const a = [...pool];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a.slice(0, Math.max(0, count));
}
