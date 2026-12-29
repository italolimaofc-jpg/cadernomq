import aliases from "./aliases-taxonomia-etapa-a.json";
import type { PublicFilters } from "./public-query";

export function relatedPublicTopics(area: string, subjects: readonly string[]): string[] {
  const result = new Set(subjects);
  // Resolve both labels in this area only. Keep the residual legacy rows searchable.
  for (let changed = true; changed;) {
    changed = false;
    for (const alias of aliases) {
      if (alias.area !== area || (!result.has(alias.legado) && !result.has(alias.canonico)))
        continue;
      const before = result.size;
      result.add(alias.legado);
      result.add(alias.canonico);
      if (result.size !== before) changed = true;
    }
  }
  return [...result];
}

export function expandLegacyPublicTopics(filters: PublicFilters): PublicFilters {
  const [area] = filters.area;
  if (!area || filters.area.length !== 1) return filters;
  if (!filters.subject.length) {
    const exact = aliases.find(
      (alias) =>
        alias.area === area &&
        (alias.legado === filters.search.trim() || alias.canonico === filters.search.trim()),
    );
    return exact
      ? { ...filters, subject: relatedPublicTopics(area, [filters.search.trim()]), search: "" }
      : filters;
  }
  const subjects = relatedPublicTopics(area, filters.subject);
  return subjects.length === filters.subject.length ? filters : { ...filters, subject: subjects };
}

export type PublicTopicPair = { area: string; subject: string };

/** Supplement, rather than widening the Cartesian product of area and subject.
 * Old servers that do not understand the supplemental field still apply the
 * original filters safely; new SQL considers each alias in its own area.
 */
export function withLegacyPublicTopicPairs(filters: PublicFilters): PublicFilters & { area_subject_pairs?: PublicTopicPair[] } {
  const expanded = expandLegacyPublicTopics(filters);
  if (filters.area.length < 2 || !filters.subject.length) return expanded;
  const pairs = supplementalLegacyPublicTopicPairs(filters.area, filters.subject);
  return pairs.length ? { ...expanded, area_subject_pairs: pairs } : expanded;
}

export function supplementalLegacyPublicTopicPairs(areas: readonly string[], subjects: readonly string[]): PublicTopicPair[] {
  const pairs = new Map<string, PublicTopicPair>();
  const selected = new Set(subjects);
  for (const area of new Set(areas)) {
    for (const subject of relatedPublicTopics(area, subjects)) {
      if (selected.has(subject)) continue;
      const pair = { area, subject };
      pairs.set(JSON.stringify([area, subject]), pair);
    }
  }
  return [...pairs.values()];
}

export function legacyPublicStudySubject(
  area: string,
  slug: string,
  studySlug: (name: string) => string,
  available?: readonly string[],
) {
  const matches = aliases.filter(
    (alias) =>
      alias.area === area &&
      (studySlug(alias.legado) === slug || studySlug(alias.canonico) === slug),
  );
  const alternates = [
    ...new Set(
      matches.flatMap((alias) =>
        studySlug(alias.legado) === slug ? [alias.canonico] : [alias.legado],
      ),
    ),
  ];
  return available ? alternates.find((name) => available.includes(name)) : alternates[0];
}

export function legacyPublicTopicMatches(
  area: string,
  subject: string,
  term: string,
  normalize: (value: string) => string,
) {
  return relatedPublicTopics(area, [subject]).some(
    (name) => name !== subject && normalize(name).includes(term),
  );
}
