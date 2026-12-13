/** Limit mounted cards, keeping each complete group available for selection and totals. */
export function visibleQuestionGroups<T>(groups: readonly (readonly [string, readonly T[]])[], limit: number) {
  const result: { name: string; all: readonly T[]; shown: readonly T[] }[] = [];
  let visible = 0;
  let total = 0;
  for (const [name, all] of groups) {
    total += all.length;
    const count = Math.max(0, Math.min(all.length, limit - visible));
    if (!count) continue;
    result.push({ name, all, shown: count === all.length ? all : all.slice(0, count) });
    visible += count;
  }
  return { groups: result, total, visible };
}
