import { describe, expect, it } from "vitest";
import aliases from "@/lib/aliases-taxonomia-etapa-a.json";
import { parsePublicSearch } from "@/lib/public-query";
import { studySlug } from "@/lib/study-navigation";
import {
  expandLegacyPublicTopics,
  legacyPublicStudySubject,
  legacyPublicTopicMatches,
} from "@/lib/public-taxonomy";

describe("aliases da Etapa A", () => {
  it.each(aliases)(
    "mantém o filtro e o link legado de $area / $legado",
    ({ area, legado, canonico }) => {
      const filters = parsePublicSearch({
        area: [area],
        subject: [legado],
        search: "enunciado",
        page: 2,
        tags: ["tema"],
      });
      expect(expandLegacyPublicTopics(filters)).toEqual({
        ...filters,
        subject: expect.arrayContaining([legado, canonico]),
      });
      expect(legacyPublicStudySubject(area, studySlug(legado), studySlug, [canonico])).toBe(
        canonico,
      );
      if (studySlug(legado) !== studySlug(canonico))
        expect(legacyPublicStudySubject(area, studySlug(canonico), studySlug, [legado])).toBe(
          legado,
        );
      expect(
        expandLegacyPublicTopics(parsePublicSearch({ area: [area], search: canonico })),
      ).toMatchObject({ subject: expect.arrayContaining([canonico, legado]), search: "" });
      expect(expandLegacyPublicTopics({ ...filters, area: [area, "Outra área"] }).subject).toEqual([
        legado,
      ]);
      expect(
        legacyPublicTopicMatches(area, legado, canonico.toLowerCase(), (name) =>
          name.toLowerCase(),
        ),
      ).toBe(true);
      expect(
        legacyPublicTopicMatches(area, canonico, legado.toLowerCase(), (name) =>
          name.toLowerCase(),
        ),
      ).toBe(true);
      expect(
        expandLegacyPublicTopics(parsePublicSearch({ area: [area], search: legado })),
      ).toMatchObject({ subject: expect.arrayContaining([legado, canonico]), search: "" });
      expect(expandLegacyPublicTopics({ ...filters, subject: [canonico] }).subject).toEqual(
        expect.arrayContaining([canonico, legado]),
      );
      expect(expandLegacyPublicTopics({ ...filters, area: ["Área diferente"] }).subject).toEqual([
        legado,
      ]);
    },
  );
});
