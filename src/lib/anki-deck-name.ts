/** Anki encodes nested subdecks with "::". Keep the original path for
 * taxonomy, reimport identity and duplicate handling; only the title is shortened. */
export function ankiDeckLeafName(path: string): string {
  const parts = path.split("::").map((part) => part.trim()).filter(Boolean);
  return parts.at(-1) || "Baralho importado";
}