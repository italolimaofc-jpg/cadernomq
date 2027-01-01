import gallery from "./summary-cover-gallery.json";
import groups from "./study-area-groups.json";

const normalized = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const slugs = new Map(Object.entries(gallery).map(([slug, name]) => [normalized(name), slug]));
export const studyAreaGallerySlug = (name: string) => slugs.get(normalized(name)) ?? null;

/** Same stable keys on web and mobile. Unknown labels are not merged by stripping accents. */
export function studyAreaCoverKey(name: string): string | null {
  const slug = studyAreaGallerySlug(name);
  if (slug) return slug;
  const trimmed = name.trim().normalize("NFC");
  if (!trimmed) return null;
  const key = "custom-" + Array.from(trimmed, (ch) => ch.codePointAt(0)!.toString(36)).join("_");
  return key.length <= 512 ? key : null;
}
const placement = new Map<string, [number, number]>();
groups.forEach((group, index) =>
  group.slice(1).forEach((slug, order) => placement.set(slug!, [index, order])),
);
export function groupStudyAreas<T extends { name: string }>(rows: readonly T[]) {
  const result = [
    ...groups.map((group) => ({ name: group[0]!, rows: [] as T[] })),
    { name: "Outras áreas", rows: [] as T[] },
  ];
  const position = (row: T) =>
    placement.get(studyAreaGallerySlug(row.name) ?? "") ?? [groups.length, Infinity];
  for (const row of rows) result[position(row)[0]!]!.rows.push(row);
  for (const group of result)
    group.rows.sort(
      (a, b) => position(a)[1]! - position(b)[1]! || a.name.localeCompare(b.name, "pt-BR"),
    );
  return result.filter((group) => group.rows.length > 0);
}
