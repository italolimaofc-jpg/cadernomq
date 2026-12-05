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

export function publicTagArrayFilter(tags: string[]) {
  // Quote each element for PostgreSQL array input, including commas and braces in labels.
  const quoted = tags.map((tag) => '"' + publicTagKey(tag).replace(/["\\]/g, "\\$&") + '"');
  return "{" + quoted.join(",") + "}";
}
