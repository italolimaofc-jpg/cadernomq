import type { Attempt } from "./store";

/** Review-of-errors rule: a wrong question leaves the list only after `goal` correct answers, each at least `gapH` hours apart. */
export type ReviewCfg = { goal: number; gapH: number };
export const GOALS = [1, 2, 3, 4, 5];
export const GAPS = [0, 4, 12, 24, 48, 72];
const KEY = "review-cfg";
export const DEFAULT_CFG: ReviewCfg = { goal: 1, gapH: 0 };

export function getReviewCfg(): ReviewCfg {
  if (typeof window === "undefined") return DEFAULT_CFG;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return {
      goal: GOALS.includes(saved.goal) ? saved.goal : DEFAULT_CFG.goal,
      gapH: GAPS.includes(saved.gapH) ? saved.gapH : DEFAULT_CFG.gapH,
    };
  } catch {
    return DEFAULT_CFG;
  }
}
export function setReviewCfg(c: ReviewCfg) {
  localStorage.setItem(KEY, JSON.stringify(c));
  window.dispatchEvent(new Event("review-settings"));
}

/** Streak fields for a new answer given the previous attempt. */
export function nextStreak(
  prev: Attempt | undefined,
  correct: boolean,
  gapH: number,
  now = Date.now(),
): Pick<Attempt, "streak" | "streakAt"> {
  if (!prev) return {};
  const inReview = !prev.correct || prev.streak !== undefined;
  if (!inReview) return {};
  if (!correct) return { streak: 0 };
  const s = prev.streak ?? 0;
  if (!s || prev.streakAt === undefined) return { streak: s + 1, streakAt: now };
  if (now - prev.streakAt >= gapH * 3_600_000) return { streak: s + 1, streakAt: now };
  return { streak: s, streakAt: prev.streakAt };
}

export function inReview(a: Attempt | undefined, goal: number) {
  if (!a) return false;
  if (a.streak === undefined) return !a.correct;
  return a.streak < goal;
}

/** Ms remaining until the next correct answer counts (0 = ready). */
export function waitMs(a: Attempt | undefined, gapH: number, now = Date.now()) {
  if (!a?.streak || a.streakAt === undefined) return 0;
  return Math.max(0, a.streakAt + gapH * 3_600_000 - now);
}
