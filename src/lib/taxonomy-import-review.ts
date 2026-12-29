import { taxonomyIndex, type TaxonomyV2, type TaxonomyReview } from "./canonical-taxonomy";
import type { QuestionTopic } from "./study-question-filters";
import { md5 } from "js-md5";

export type ImportReviewRow = TaxonomyReview & {
  sourceIndex: number;
  entityId: string;
  sourceFingerprint: string;
  raw: unknown;
};
export type ImportTaxonomyReview = {
  revision: number;
  manifestHash: string;
  pending: ImportReviewRow[];
  accepted: number;
};

/** All incoming fields are preserved; the editorial report is separate from import data. */
export function auditTaxonomyImport(
  raw: string,
  items: readonly QuestionTopic[],
  catalog: TaxonomyV2,
): ImportTaxonomyReview {
  const data: unknown = JSON.parse(raw);
  const source: unknown[] = Array.isArray(data)
    ? data
    : data && typeof data === "object" && "questions" in data && Array.isArray(data.questions)
      ? data.questions
      : [];
  if (source.length !== items.length)
    throw new Error("Falha ao reconciliar itens originais do JSON");
  const index = taxonomyIndex(catalog);
  const pending: ImportReviewRow[] = [];
  items.forEach((item, i) => {
    const review = index.review(item);
    if (review.kind !== "canonical") {
      const raw = source[i];
      // Fingerprint is a local review key, not a security hash nor question ID.
      const sourceFingerprint = md5(JSON.stringify(raw));
      pending.push({
        ...review,
        entityId: review.reviewId,
        reviewId: "import:" + sourceFingerprint + ":" + (i + 1),
        sourceIndex: i + 1,
        sourceFingerprint,
        raw,
      });
    }
  });
  return {
    revision: catalog.revision,
    manifestHash: catalog.manifestHash,
    pending,
    accepted: items.length - pending.length,
  };
}
