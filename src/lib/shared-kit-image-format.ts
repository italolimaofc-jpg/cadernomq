/** Copies embedded in shared summaries must be bounded raster images, not arbitrary data URLs. */
export function isSharedKitWebp(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 256 * 1024) return false;
  const data = /^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)?.[1];
  if (!data || data.length < 28 || data.length % 4 !== 0) return false;
  try {
    const header = atob(data.slice(0, 28));
    return header.startsWith("RIFF") && header.slice(8, 12) === "WEBP";
  } catch {
    return false;
  }
}
