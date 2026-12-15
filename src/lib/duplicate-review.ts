import { fingerprint } from "./duplicates";

export type Version = { statement: string; options?: unknown; answer?: string | null; area?: string;
  subject?: string; banca?: string | null; instituicao?: string | null; ano?: number | null;
  explanation?: string | null; images?: string[]; tags?: string[] | undefined; source?: string; history?: boolean };
export type StoredVersion = Version & { id: string };
export function reviewGroups<T extends Version>(incoming: T[], saved: StoredVersion[]) {
  const byKey = new Map<string, StoredVersion>();
  for (const item of saved) if (!byKey.has(fingerprint(item))) byKey.set(fingerprint(item), item);
  const groups = new Map<string, { saved?: StoredVersion | undefined; incoming: T[] }>();
  for (const item of incoming) {
    const key = fingerprint(item);
    const group = groups.get(key) ?? { saved: byKey.get(key), incoming: [] as T[] };
    group.incoming.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}
export function replacementFields(previous: Version, next: Version) {
  return {
    area: next.area && next.area !== "Geral" ? next.area : previous.area ?? "Geral",
    subject: next.subject && next.subject !== "Geral" ? next.subject : previous.subject ?? "Geral",
    explanation: next.explanation || previous.explanation || null,
    images: next.images?.length ? next.images : previous.images ?? [],
    tags: next.tags?.length ? next.tags : previous.tags ?? [],
    instituicao: next.instituicao || previous.instituicao || previous.banca || null,
    ano: next.ano ?? previous.ano ?? null,
  };
}
