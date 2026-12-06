export const MIN_SUMMARY_IMAGE_WIDTH = 10;
export const MAX_SUMMARY_IMAGE_WIDTH = 100;

/** Width is a percentage of the summary body, never a CSS declaration. */
export function summaryImageWidth(value: unknown): number | null {
  const numeric = typeof value === "number" ? value
    : typeof value === "string" && /^\d{1,3}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(numeric) && numeric >= MIN_SUMMARY_IMAGE_WIDTH && numeric <= MAX_SUMMARY_IMAGE_WIDTH
    ? numeric : null;
}
