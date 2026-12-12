import { z } from "zod";

export const MAX_FLASHCARD_IMAGE_BYTES = 10 * 1024 * 1024;
const coordinate = z.number().min(0).max(1);
const point = z.object({ x: coordinate, y: coordinate });
const mask = point.extend({
  width: coordinate.positive(),
  height: coordinate.positive(),
}).refine((m) => m.x + m.width <= 1 + Number.EPSILON && m.y + m.height <= 1 + Number.EPSILON);

export const imageAnnotation = z.object({ tip: point, label: point, mask: mask.optional() });

export type ImageAnnotation = z.infer<typeof imageAnnotation>;
export type ImageArrow = ImageAnnotation & { id: string; answer: string };

export function isFlashcardImage(source: string) {
  const data = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(source)?.[1];
  return !!data && data.length % 4 === 0 &&
    data.length / 4 * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0) <= MAX_FLASHCARD_IMAGE_BYTES;
}
