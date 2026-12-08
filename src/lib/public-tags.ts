export const MAX_PUBLIC_TAGS = 10;
export const MAX_PUBLIC_TAG_LENGTH = 40;

export function cleanPublicTag(label: string) {
  return label.normalize("NFC").replace(/\s+/g, " ").trim();
}

// Match public.public_tag_key, independent of the database locale.
export function publicTagKey(label: string) {
  return cleanPublicTag(label)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

export function parsePublicTags(labels: string[]) {
  const selected = new Map<string, string>();
  for (const raw of labels) {
    const label = cleanPublicTag(raw);
    const key = publicTagKey(label);
    if (key && [...label].length <= MAX_PUBLIC_TAG_LENGTH && !selected.has(key)) {
      selected.set(key, label);
      if (selected.size === MAX_PUBLIC_TAGS) break;
    }
  }
  return [...selected.values()];
}

/** Validate an import before showing its preview or writing any batch. */
export function parsePublicImportTags(value: unknown, questionNumber: number): string[] {
  if (value === undefined) return [];
  const prefix = `Questão ${questionNumber}:`;
  if (!Array.isArray(value) || value.some(tag => typeof tag !== "string")) {
    throw new Error(`${prefix} "tags" deve ser uma lista de textos.`);
  }
  const labels = new Map<string, string>();
  for (const raw of value) {
    const label = cleanPublicTag(raw);
    const key = publicTagKey(label);
    if (!key || [...label].length > MAX_PUBLIC_TAG_LENGTH) {
      throw new Error(`${prefix} cada tag deve ter de 1 a ${MAX_PUBLIC_TAG_LENGTH} caracteres.`);
    }
    if (!labels.has(key)) labels.set(key, label);
  }
  if (labels.size > MAX_PUBLIC_TAGS) {
    throw new Error(`${prefix} use até ${MAX_PUBLIC_TAGS} tags distintas.`);
  }
  return [...labels.values()];
}

export function publicTagArrayFilter(tags: string[]) {
  // Quote each element for PostgreSQL array input, including commas and braces in labels.
  const quoted = tags.map((tag) => '"' + publicTagKey(tag).replace(/["\\]/g, "\\$&") + '"');
  return "{" + quoted.join(",") + "}";
}

export const PUBLIC_TAGS_UNAVAILABLE =
  "As tags oficiais ainda não estão disponíveis no Banco Público.";

export function isMissingPublicTagSchema(error: { code: string; message: string }) {
  if (error.code === "PGRST202") return error.message.includes("search_public_tags");
  return ["42703", "PGRST204"].includes(error.code) && /\b(?:tags|tag_keys)\b/.test(error.message);
}

export type PublicTagOption = { label: string; key: string };

type TaggedPublicRow = { id: string; tags: string[] };

/** Read all matching tag pages, not just the questions visible in the UI. */
export async function collectPublicTagOptions(
  readPage: (after: string | undefined) => Promise<TaggedPublicRow[]>,
  pageSize: number,
): Promise<PublicTagOption[]> {
  const byKey = new Map<string, string>();
  let after: string | undefined;
  for (;;) {
    const page = await readPage(after);
    for (const { tags } of page) {
      for (const tag of tags) {
        const key = publicTagKey(tag);
        const existing = byKey.get(key);
        if (key && (existing === undefined || tag < existing)) byKey.set(key, tag);
      }
    }
    const last = page.at(-1)?.id;
    if (page.length < pageSize || !last || last === after) break;
    after = last;
  }
  return Array.from(byKey, ([key, label]) => ({ key, label }))
    .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

/** Match the global picker: starts-with results, then contains, then alphabetical. */
export function filterPublicTagOptions(
  options: PublicTagOption[],
  term: string,
  selected: ReadonlySet<string>,
  limit: number,
) {
  const prefix: PublicTagOption[] = [];
  const contains: PublicTagOption[] = [];
  for (const option of options) {
    if (selected.has(option.key)) continue;
    if (option.key.startsWith(term)) prefix.push(option);
    else if (option.key.includes(term)) contains.push(option);
  }
  return [...prefix, ...contains].slice(0, limit);
}
