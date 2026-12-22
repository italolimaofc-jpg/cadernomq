/** Spaced repetition (SM-2 adaptation) for flashcards. */

export type Rating = "nao_sei" | "dificil" | "sei";
export const RATINGS: { id: Rating; label: string }[] = [
  { id: "nao_sei", label: "Não sei" },
  { id: "dificil", label: "Tenho dificuldade" },
  { id: "sei", label: "Sei" },
];

export type Mastery = "novo" | "aprendendo" | "dificil" | "dominado";
export const MASTERY_LABEL: Record<Mastery, string> = {
  novo: "Não estudado",
  aprendendo: "Aprendendo",
  dificil: "Com dificuldade",
  dominado: "Dominado",
};

export type SrsState = { intervalDays: number; ease: number; reps: number; mastery: Mastery };
export const NEW_SRS: SrsState = { intervalDays: 0, ease: 2.5, reps: 0, mastery: "novo" };

const DAY = 24 * 60 * 60_000;

/**
 * Computes the next review state from the current one and the user's rating.
 * - "nao_sei": resets progress, reviews again in 10 minutes.
 * - "dificil": short interval (at least 1 day, grows slowly).
 * - "sei": SM-2 growth — 1 day, 3 days, then interval × ease.
 */
export function schedule(
  state: SrsState,
  rating: Rating,
  now = Date.now(),
): SrsState & { nextDue: number } {
  let { intervalDays, ease, reps } = state;
  let nextDue: number;
  if (rating === "nao_sei") {
    reps = 0;
    intervalDays = 0;
    ease = Math.max(1.3, ease - 0.2);
    nextDue = now + 10 * 60_000;
  } else if (rating === "dificil") {
    reps += 1;
    intervalDays = Math.max(1, Math.round((intervalDays || 1) * 1.2));
    ease = Math.max(1.3, ease - 0.15);
    nextDue = now + intervalDays * DAY;
  } else {
    reps += 1;
    intervalDays = reps === 1 ? 1 : reps === 2 ? 3 : Math.round(intervalDays * ease);
    ease = Math.min(3, ease + 0.1);
    nextDue = now + intervalDays * DAY;
  }
  const mastery: Mastery =
    rating === "nao_sei"
      ? "dificil"
      : reps >= 3 && rating === "sei" && intervalDays >= 7
        ? "dominado"
        : "aprendendo";
  return { intervalDays, ease, reps, mastery, nextDue };
}

/** Cards due for review right now (never studied count as due). */
export function isDue(nextDue: number | null, now = Date.now()) {
  return nextDue === null || nextDue <= now;
}

/** Display the interval that the existing scheduler would actually assign.
 * Keep this derived from schedule(), never duplicate its rules in the UI.
 */
export function reviewIntervalLabel(state: SrsState, rating: Rating): string {
  const next = schedule(state.mastery === "novo" ? NEW_SRS : state, rating, 0);
  if (next.intervalDays === 0) return `${Math.round(next.nextDue / 60_000)} min`;
  return `${next.intervalDays} ${next.intervalDays === 1 ? "dia" : "dias"}`;
}
