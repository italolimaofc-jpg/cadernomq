// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { syncOfflineFlashcardQueue } from "../lib/flashcards-offline";
const mock = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), refresh: vi.fn(async () => {}) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getUser: mock.getUser }, rpc: mock.rpc } }));
vi.mock("@/lib/flashcards", () => ({ getFlashcardImage: vi.fn(), refreshFlashcards: mock.refresh }));
vi.mock("@capacitor/core", () => ({ Capacitor: {} }));
const owner = "owner";
function fixture(ids: string[]) {
  let queue = ids.map((id, at) => ({ id, owner, at, cardId: id, rating: "sei" as const }));
  return {
    activeOwner: () => owner,
    saveDeck: async () => {},
    listReviews: async () => queue,
    removeReview: async (_owner: string, id: string) => { queue = queue.filter((event) => event.id !== id); },
  };
}
function response(data: string | null, error: unknown = null) {
  return { abortSignal: async () => ({ data, error }) };
}
beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  mock.getUser.mockResolvedValue({ data: { user: { id: owner } }, error: null });
});
describe("offline flashcard synchronization", () => {
  it("retains a pending evaluation across reconnect failures and clears it after confirmation", async () => {
    const cache = fixture(["1"]);
    mock.rpc.mockReturnValueOnce(response(null, new Error("network"))).mockReturnValueOnce(response("duplicate"));
    expect(await syncOfflineFlashcardQueue(owner, cache)).toMatchObject({ pending: 1, synced: 0, retry: true });
    expect(await syncOfflineFlashcardQueue(owner, cache)).toMatchObject({ pending: 0, synced: 1, retry: false });
    expect(mock.rpc.mock.calls.map(([_, input]) => input.p_event_id)).toEqual(["1", "1"]);
  });
  it("retains deleted-card evaluations without preventing later evaluations", async () => {
    const cache = fixture(["1", "2"]);
    mock.rpc.mockReturnValueOnce(response("missing")).mockReturnValueOnce(response("applied"));
    expect(await syncOfflineFlashcardQueue(owner, cache)).toMatchObject({ pending: 1, synced: 1, retry: false });
    expect((await cache.listReviews()).map(x => x.id)).toEqual(["1"]);
  });
  it("does not send anything while offline or for a different signed-in account", async () => {
    const cache = fixture(["1"]);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    expect(await syncOfflineFlashcardQueue(owner, cache)).toBeNull();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    mock.getUser.mockResolvedValueOnce({ data: { user: { id: "someone-else" } }, error: null });
    expect(await syncOfflineFlashcardQueue(owner, cache)).toMatchObject({ pending: 1, synced: 0 });
    expect(mock.rpc).not.toHaveBeenCalled();
  });
});
