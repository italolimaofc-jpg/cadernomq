// @vitest-environment node
import { expect, it, vi } from "vitest";
const M = vi.hoisted(() => ({
  fetch: vi.fn(),
  owner: "10000000-0000-4000-8000-000000000001",
  deck: "10000000-0000-4000-8000-000000000002",
  id: "10000000-0000-4000-8000-000000000003",
}));
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient("https://fixture.invalid", "fake-anon-key", {
    global: { fetch: M.fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  vi.spyOn(client.auth, "getSession").mockResolvedValue({
    data: { session: { user: { id: M.owner }, access_token: "fixture" } as never },
    error: null,
  });
  return { supabase: client };
});
import {
  deleteBlankFlashcards,
  readBlankFlashcards,
  FLASHCARD_BLANK_SQL_REGEX,
} from "@/lib/flashcard-bulk";
it("gera consultas PostgREST de junção privada e regex, com delete de IDs e baralhos concretos", async () => {
  const requests: { url: URL; method: string }[] = [];
  M.fetch.mockImplementation(async (input: RequestInfo | URL, init: RequestInit | undefined) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    requests.push({ url, method });
    expect(url.hostname).toBe("fixture.invalid");
    return new Response(
      JSON.stringify(
        method === "DELETE"
          ? [{ id: M.id }]
          : [
              {
                id: M.id,
                deck_id: M.deck,
                front: "Pergunta [...]",
                flashcard_decks: { name: "Curso", user_id: M.owner, is_public: false },
              },
            ],
      ),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  const rows = await readBlankFlashcards(M.owner);
  expect(rows).toHaveLength(1);
  const result = await deleteBlankFlashcards(M.owner, rows);
  expect(result.confirmed).toEqual([M.id]);
  expect(requests.map((r) => r.method)).toEqual(["GET", "GET", "DELETE"]);
  for (const request of requests) {
    expect(request.url.searchParams.get("user_id")).toBe("eq." + M.owner);
    expect(request.url.searchParams.get("front")).toBe("match." + FLASHCARD_BLANK_SQL_REGEX);
    expect(request.url.searchParams.get("image_annotation")).toBe("is.null");
  }
  expect(requests[0]!.url.searchParams.get("select")).toContain("flashcard_decks!inner(");
  expect(requests[0]!.url.searchParams.get("flashcard_decks.user_id")).toBe("eq." + M.owner);
  expect(requests[0]!.url.searchParams.get("flashcard_decks.is_public")).toBe("eq.false");
  expect(requests[2]!.url.searchParams.get("id")).toBe("in.(" + M.id + ")");
  expect(requests[2]!.url.searchParams.get("or")).toContain("deck_id.eq." + M.deck);
});
