import { z } from "zod";

export const MAX_FLASHCARD_IMAGE_BYTES = 10 * 1024 * 1024;
const coordinate = z.number().min(0).max(1);
const point = z.object({ x: coordinate, y: coordinate });
const mask = point
  .extend({
    width: coordinate.positive(),
    height: coordinate.positive(),
  })
  .refine((m) => m.x + m.width <= 1 + Number.EPSILON && m.y + m.height <= 1 + Number.EPSILON);

export const flashcardArrowColor = /^#[0-9a-f]{6}$/i;
export const imageAnnotation = z
  .object({
    tip: point,
    label: point,
    mask: mask.optional(),
    maskOnly: z.literal(true).optional(),
    color: z.string().regex(flashcardArrowColor).optional(),
  })
  .refine((annotation) => !annotation.maskOnly || !!annotation.mask);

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

function validDimensions(raw: string, mime: string) {
  const byte = (i: number) => raw.charCodeAt(i);
  const be = (i: number) => byte(i) * 256 + byte(i + 1);
  const le = (i: number) => byte(i) + byte(i + 1) * 256;
  const valid = (w: number, h: number) => w > 0 && h > 0 && w * h <= 25_000_000;
  if (mime === "png")
    return valid(be(16) * 65536 + be(18), be(20) * 65536 + be(22)) && raw.slice(-8, -4) === "IEND";
  if (mime === "webp") {
    const kind = raw.slice(12, 16);
    if (kind === "VP8X") return valid(1 + le(24) + 65536 * byte(26), 1 + le(27) + 65536 * byte(29));
    if (kind === "VP8L" && byte(20) === 47 && raw.length >= 25)
      return valid(1 + (le(21) & 16383), 1 + ((le(22) >> 6) | ((byte(24) & 15) << 10)));
    return kind === "VP8 " && raw.length >= 30 && valid(le(26) & 16383, le(28) & 16383);
  }
  if (mime === "jpeg") {
    let i = 2;
    while (i + 4 < raw.length && byte(i) === 255) {
      while (byte(i) === 255) i++;
      const marker = byte(i++);
      if (marker === 218 || marker === 217 || be(i) < 2) break;
      if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker))
        return valid(be(i + 5), be(i + 3));
      i += be(i);
    }
  }
  return false;
}
export function isFlashcardImage(source: string) {
  const data = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(source)?.[1];
  if (!data || data.length % 4 || data.length > 14_000_000) return false;
  const raw = atob(data);
  if (btoa(raw) !== data) return false;
  const mime =
    raw.startsWith("\x89PNG\r\n\x1a\n") && raw.slice(12, 16) === "IHDR"
      ? "png"
      : raw.startsWith("\xff\xd8\xff")
        ? "jpeg"
        : raw.startsWith("RIFF") && raw.slice(8, 12) === "WEBP"
          ? "webp"
          : "";
  return (
    validDimensions(raw, mime) &&
    source.startsWith("data:image/" + mime + ";") &&
    (data.length / 4) * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0) <=
      MAX_FLASHCARD_IMAGE_BYTES
  );
}
