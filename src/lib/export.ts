import type { Question } from "./store";
import { taxonomy } from "./filters";

/** Same shape the JSON importer reads, so another user can import the file directly. */
export function toExportJson(qs: Question[], tags: Record<string, string[]> = {}) {
  return qs.map((q) => ({
    area: q.area, subject: q.subject, statement: q.statement, options: q.options,
    answer: q.answer, explanation: q.explanation, images: q.images, tags: tags[q.id] ?? [],
  }));
}

export function downloadJson(qs: Question[], tags: Record<string, string[]>, name = "caderno-questoes.json") {
  const blob = new Blob([JSON.stringify({ questions: toExportJson(qs, tags) }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function downloadTaxonomy(qs: Question[]) {
  const blob = new Blob([JSON.stringify(taxonomy(qs), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "areas-e-assuntos.json";
  a.click();
  URL.revokeObjectURL(a.href);
}
