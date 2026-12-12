import { z } from "zod";

export const MAX_FLASHCARD_IMAGE_BYTES = 10 * 1024 * 1024;
const coordinate = z.number().min(0).max(1);
const point = z.object({ x: coordinate, y: coordinate });
const mask = point.extend({
  width: coordinate.positive(),
  height: coordinate.positive(),
}).refine((m) => m.x + m.width <= 1 + Number.EPSILON && m.y + m.height <= 1 + Number.EPSILON);

export const flashcardArrowColor = /^#[0-9a-f]{6}$/i;
export const imageAnnotation = z.object({
  tip: point,
  label: point,
  mask: mask.optional(),
  maskOnly: z.literal(true).optional(),
  color: z.string().regex(flashcardArrowColor).optional(),
}).refine((annotation) => !annotation.maskOnly || !!annotation.mask);

export type ImageAnnotation = z.infer<typeof imageAnnotation>;
export type ImageArrow = ImageAnnotation & { id: string; answer: string };

export function imageMaskOnly(mask: NonNullable<ImageAnnotation["mask"]>): ImageAnnotation {
  const center = { x: mask.x + mask.width / 2, y: mask.y + mask.height / 2 };
  return { maskOnly: true, mask, tip: center, label: center };
}

export function imageMarkName(annotation: ImageAnnotation, index: number) {
  return `${annotation.maskOnly ? "Máscara" : "Seta"} ${index + 1}`;
}

export function imageArrowStart({ tip, label, mask }: ImageAnnotation) {
  if (!mask) return label;

  const x = mask.x + mask.width / 2;
  const y = mask.y + mask.height / 2;
  const dx = tip.x - x;
  const dy = tip.y - y;
  const relativeX = Math.abs(dx) / (mask.width / 2);
  const relativeY = Math.abs(dy) / (mask.height / 2);

  if (relativeX <= 1 && relativeY <= 1) return { x, y };
  if (relativeX >= relativeY) return { x: dx < 0 ? mask.x : mask.x + mask.width, y };
  return { x, y: dy < 0 ? mask.y : mask.y + mask.height };
}

export function isFlashcardImage(source: string) {
  const data = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(source)?.[1];
  return !!data && data.length % 4 === 0 &&
    data.length / 4 * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0) <= MAX_FLASHCARD_IMAGE_BYTES;
}
