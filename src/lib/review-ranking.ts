export type ReviewTopic = { id: string; area: string; subject: string };
export type ReviewFilter = { area?: string | undefined; subject?: string | undefined };
export type ReviewRank = ReviewFilter & { count: number };

const pt = new Intl.Collator("pt-BR");

export function matchesReview(q: ReviewTopic, { area, subject }: ReviewFilter) {
  return (area === undefined || q.area === area)
    && (subject === undefined || q.subject === subject);
}

export function rankReview(rows: readonly ReviewTopic[]) {
  const areas = new Map<string, ReviewRank>();
  const subjects = new Map<string, ReviewRank>();
  const seen = new Set<string>();
  function add(rows: Map<string, ReviewRank>, key: string, filter: ReviewFilter) {
    const row = rows.get(key);
    if (row) row.count++;
    else rows.set(key, { ...filter, count: 1 });
  }
  for (const { id, area, subject } of rows) {
    if (seen.has(id)) continue;
    seen.add(id);
    add(areas, area, { area });
    add(subjects, JSON.stringify([area, subject]), { area, subject });
  }
  const sorted = (rows: Map<string, ReviewRank>) => [...rows.values()].sort((a, b) =>
    b.count - a.count || pt.compare(a.subject ?? a.area ?? "", b.subject ?? b.area ?? "")
      || pt.compare(a.area ?? "", b.area ?? ""),
  );
  return { areas: sorted(areas), subjects: sorted(subjects) };
}

export function reviewFilterOptions<T extends string>(values: T[]): T[] {
  return [...new Set(values)].sort(pt.compare);
}
