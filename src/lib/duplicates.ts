type Q = { statement: string; options?: unknown; answer?: string | null };

const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** Two questions are duplicates only when statement, options and answer all match (ignoring spacing/case). */
export function fingerprint(q: Q): string {
  return [norm(q.statement ?? ""), norm(JSON.stringify(Array.isArray(q.options) ? q.options.map((option: unknown) => {
    if (!option || typeof option !== "object") return option;
    const o = option as { letter?: string; text?: string };
    return [o.letter ?? "", o.text ?? ""];
  }) : q.options ?? null)), norm(q.answer ?? "")].join("\u0001");
}

/**
 * Indexed candidate prefix, not an identity. Keep in sync with SQL v1.
 * Decompose before keeping ASCII letters/digits, so canonical accents, case
 * and whitespace differences do not exclude a legacy fingerprint match.
 * Even an empty prefix is a valid lookup key; always verify fingerprint().
 */
export function publicImportStatementKey(statement: string): string {
  return statement.normalize("NFD").replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(/[^a-z0-9]/g, "").slice(0, 160);
}

/** Split incoming questions into new ones and repeats (vs. existing bank and within the batch). */
export function splitNew<T extends Q>(incoming: T[], existing: Q[]): { fresh: T[]; repeated: T[] } {
  const seen = new Set(existing.map(fingerprint));
  const fresh: T[] = [], repeated: T[] = [];
  for (const q of incoming) {
    const f = fingerprint(q);
    if (seen.has(f)) repeated.push(q); else { seen.add(f); fresh.push(q); }
  }
  return { fresh, repeated };
}

/** Group duplicates; keep the first copy that has history (keepScore > 0), else the earliest. */
export function findDuplicateGroups<T extends Q & { id: string }>(qs: T[], keepScore: (q: T) => number = () => 0) {
  const map = new Map<string, T[]>();
  for (const q of qs) { const f = fingerprint(q); map.set(f, [...(map.get(f) ?? []), q]); }
  return [...map.values()].filter((g) => g.length > 1).map((g) => {
    const keep = g.reduce((best, q) => (keepScore(q) > keepScore(best) ? q : best), g[0]!);
    return { keep, remove: g.filter((q) => q !== keep) };
  });
}
