import type { Rating } from "./srs";

export type ReviewEvent = { id: string; cardId: string; rating: Rating; reviewedAt: string };
type Result = { data: string | null; error: { code?: string } | null; status: number };
type Outcome = "applied" | "recorded" | "duplicate" | "missing" | "cancelled";

/** Retries use the same event ID and timestamp, so a lost response cannot grade twice. */
export async function sendReviewEvent(
  event: ReviewEvent,
  send: (event: ReviewEvent) => PromiseLike<Result>,
  isCurrentOwner: () => boolean,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<Outcome> {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (!isCurrentOwner()) return "cancelled";
    let result: Result | undefined;
    try {
      result = await send(event);
    } catch {
      // Transport interruption: the server may already have committed this event.
    }
    if (result && !result.error) {
      if (result.data === "applied" || result.data === "recorded" || result.data === "duplicate" || result.data === "missing")
        return result.data;
      throw new Error("Resposta de revisão inválida.");
    }
    if (result && result.status !== 0 && result.status < 500 && result.status !== 408 && result.status !== 429)
      throw new Error("Não foi possível confirmar a revisão.");
    if (attempt < 5) await wait(Math.min(30_000, 1000 * 2 ** attempt));
  }
  throw new Error("Não foi possível confirmar a revisão.");
}
