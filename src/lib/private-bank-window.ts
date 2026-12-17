/** Limit mounted cards, keeping each complete group available for selection and totals. */
export function visibleQuestionGroups<T>(groups: readonly (readonly [string, readonly T[]])[], limit: number, start = 0) {
  const result: { name: string; all: readonly T[]; shown: readonly T[] }[] = [];
  let visible = 0;
  let total = 0;
  for (const [name, all] of groups) {
    const from = Math.max(0, start - total);
    const to = Math.min(all.length, limit - total);
    total += all.length;
    if (to <= from) continue;
    result.push({ name, all, shown: from === 0 && to === all.length ? all : all.slice(from, to) });
    visible += to - from;
  }
  return { groups: result, total, visible };
}
