import { taxonomyIndex, type TaxonomyV2 } from "./canonical-taxonomy";
export type QuestionTopic = { area: string; subject: string };
export type QuestionTopicFacet = { kind: string; parent: string | null; value: string };

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();

// Confirmed equivalents in the question bank. Do not fuzzy-match subjects:
// similarly named labels can be separate filters (e.g. Convulsão Febril).
const aliases = new Map<string, string>([
  ["doenca reumatica", "febre reumatica"],
  ["glomerulonefrite pos-estreptococcica (gnpe)", "glomerulonefrite pos-estreptococica"],
  ["glomerulonefrite pos-estreptococcica", "glomerulonefrite pos-estreptococica"],
  ["infeccoes do trato urinario (itu)", "infeccao do trato urinario (itu)"],
]);

function subjectKey({ area, subject }: QuestionTopic) {
  const key = normalize(subject);
  return normalize(area) === "pediatria" ? (aliases.get(key) ?? key) : key;
}

export function sameQuestionTopic(topic: QuestionTopic, question: QuestionTopic) {
  return (
    normalize(topic.area) === normalize(question.area) && subjectKey(topic) === subjectKey(question)
  );
}

export function publicStudyQuestionFilters(
  topic: QuestionTopic,
  entries: readonly QuestionTopicFacet[],
  taxonomy?: TaxonomyV2 | null,
) {
  if (taxonomy) {
    const subjects = taxonomyIndex(taxonomy).related(topic).map(p => p.subject);
    return { area: [topic.area], subject: subjects };
  }
  const subjects = entries.filter((entry) => entry.kind === "subject" && entry.parent !== null);
  const exactArea = subjects.some((entry) => entry.parent === topic.area);
  const otherAreas = [
    ...new Set(
      subjects.flatMap((entry) =>
        entry.parent && normalize(entry.parent) === normalize(topic.area) ? [entry.parent] : [],
      ),
    ),
  ];
  // Keep a single area on the request so each subject is paired with its catalog area.
  const area = exactArea ? topic.area : otherAreas.length === 1 ? otherAreas[0]! : topic.area;
  const matched = [
    ...new Set(
      subjects.flatMap((entry) =>
        entry.parent === area && sameQuestionTopic(topic, { area, subject: entry.value })
          ? [entry.value]
          : [],
      ),
    ),
  ];
  return { area: [area], subject: matched.length ? matched : [topic.subject] };
}
