export const MAX_QUESTION_IMAGE_CAPTION = 300;

export type QuestionImagePresentation = {
  layout: "stacked" | "side-by-side";
  captions: string[];
};

/** Preserve image indices, including blank captions between labeled images. */
export function parseQuestionImagePresentation(raw: unknown, imageCount: number): QuestionImagePresentation | undefined {
  if (!raw || typeof raw !== "object" || imageCount < 1) return undefined;
  const value = raw as { layout?: unknown; captions?: unknown };
  const captions = Array.isArray(value.captions) ? value.captions : [];
  const labels = Array.from({ length: imageCount }, (_, index) => {
    const caption = captions[index];
    return typeof caption === "string" ? Array.from(caption.replaceAll("\u0000", "").trim()).slice(0, MAX_QUESTION_IMAGE_CAPTION).join("") : "";
  });
  const layout = value.layout === "side-by-side" && imageCount > 1 ? "side-by-side" : "stacked";
  if (layout === "stacked" && labels.every(label => !label)) return undefined;
  return { layout, captions: labels };
}
