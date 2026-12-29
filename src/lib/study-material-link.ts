import { publicStudyQuestionFilters, type QuestionTopicFacet } from "@/lib/study-question-filters";
import { taxonomyIndex, type TaxonomyV2 } from "@/lib/canonical-taxonomy";

export type MaterialLink = { area: string; subject: string };
export const UNLINKED_LABEL = "Sem vínculo";
export const AREA_ONLY_SUBJECT = "Sem assunto";
export const UNLINKED: MaterialLink = { area: UNLINKED_LABEL, subject: UNLINKED_LABEL };
export const UNDECIDED: MaterialLink = { area: "", subject: "" };

export function isUnlinked(link: MaterialLink) {
  return link.area === UNLINKED_LABEL && link.subject === UNLINKED_LABEL;
}
export function isAreaOnly(link: MaterialLink) {
  return !!link.area && link.area !== UNLINKED_LABEL && link.subject === AREA_ONLY_SUBJECT;
}
export function sameMaterialLink(a: MaterialLink, b: MaterialLink) {
  return a.area === b.area && a.subject === b.subject;
}

export function materialLinkCatalog(facets: readonly QuestionTopicFacet[]) {
  const result = new Map<string, Set<string>>();
  for (const facet of facets) {
    const area =
      facet.kind === "area" ? facet.value : facet.kind === "subject" ? facet.parent : null;
    if (!area?.trim() || area === UNLINKED_LABEL) continue;
    if (!result.has(area)) result.set(area, new Set());
    if (
      facet.kind === "subject" &&
      facet.value.trim() &&
      ![UNLINKED_LABEL, AREA_ONLY_SUBJECT].includes(facet.value)
    ) {
      result.get(area)?.add(facet.value);
    }
  }
  return result;
}

export function resolveMaterialLink(
  link: MaterialLink,
  facets: readonly QuestionTopicFacet[],
  taxonomy?: TaxonomyV2 | null,
): MaterialLink | null {
  if (isUnlinked(link)) return UNLINKED;
  const catalog = materialLinkCatalog(facets);
  if (catalog.get(link.area)?.has(link.subject) || (isAreaOnly(link) && catalog.has(link.area)))
    return link;
  if (!link.area || !link.subject) return null;
  if (taxonomy) {
    // Preserve exact links above, and never convert historical destinations.
    if (isAreaOnly(link)) return null;
    const index = taxonomyIndex(taxonomy);
    const approved = index.approvedDestination(link);
    if (approved && approved.area === link.area && catalog.get(approved.area)?.has(approved.subject))
      return {area: approved.area, subject: approved.subject};
    const candidates = index.related(link).filter(topic => catalog.get(topic.area)?.has(topic.subject));
    return candidates.length === 1 ? candidates[0]! : null;
  }
  const match = publicStudyQuestionFilters(link, facets);
  const area = match.area[0];
  const subject = match.subject[0];
  if (!area || !catalog.has(area)) return null;
  if (isAreaOnly(link)) return { area, subject: AREA_ONLY_SUBJECT };
  return match.subject.length === 1 && subject && catalog.get(area)?.has(subject)
    ? { area, subject }
    : null;
}

/** A source can suggest a link, but never opt the user out of linking a new material. */
export function suggestMaterialLink(values: readonly MaterialLink[]): MaterialLink {
  const first = values[0];
  if (!first?.area || isUnlinked(first) || values.some((value) => value.area !== first.area))
    return UNDECIDED;
  return values.every((value) => value.subject === first.subject)
    ? { area: first.area, subject: first.subject || AREA_ONLY_SUBJECT }
    : { area: first.area, subject: AREA_ONLY_SUBJECT };
}

export const MATERIAL_LINK_REQUIRED =
  "Selecione uma área ou assunto, ou confirme que deseja continuar sem vínculo.";
