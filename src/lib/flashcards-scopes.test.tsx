import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { refreshFlashcards, useFlashcards } from "./flashcards";

const mock = vi.hoisted(() => ({
  owner: "test-owner",
  fetch: vi.fn<typeof fetch>(),
}));

vi.mock("@/lib/store", () => ({
  useSession: () => ({ ready: true, session: { user: { id: mock.owner } } }),
}));

vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return { supabase: createClient("https://fixtures.example", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: mock.fetch },
  }) };
});

afterEach(() => {
  cleanup();
  mock.fetch.mockReset();
});

it("prioriza 13 baralhos e conta 2.034 cartões em três páginas sem ler conteúdo ou mídia", async () => {
  const decks = Array.from({ length: 13 }, (_, i) => ({ id: `deck-${i}` }));
  const cards = Array.from({ length: 2034 }, (_, i) => ({
    id: String(i).padStart(4, "0"),
    deck_id: `deck-${i % 13}`,
  }));
  const queries: URL[] = [];
  mock.fetch.mockImplementation(async (input) => {
    const url = new URL(String(input));
    queries.push(url);
    if (url.pathname.endsWith("/flashcard_decks")) return Response.json(decks);
    const cursor = url.searchParams.get("id")?.slice(3);
    const offset = cursor ? cards.findIndex((card) => card.id === cursor) + 1 : 0;
    const count = Number(url.searchParams.get("limit"));
    return Response.json(cards.slice(offset, offset + count));
  });
  const { result } = renderHook(() => useFlashcards("overview"));
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current.decks).toHaveLength(13);
  expect(result.current.overview).toHaveLength(2034);
  expect(result.current.cards).toHaveLength(0);
  expect(queries[0]?.pathname).toMatch(/flashcard_decks$/);
  expect(queries.slice(1).map((url) => url.searchParams.get("id"))).toEqual([
    null,
    "gt.0999",
    "gt.1999",
  ]);
  expect(
    queries
      .slice(1)
      .every(
        (url) =>
          url.searchParams.get("user_id") === "eq.test-owner" && !url.searchParams.has("offset"),
      ),
  ).toBe(true);
  expect(result.current.overview.map((card) => card.id)).toEqual(cards.map((card) => card.id));
  expect(
    queries.every((url) => !/front|back|image/.test(url.searchParams.get("select") ?? "")),
  ).toBe(true);
});

it("restringe a navegação direta e a recuperação ao baralho solicitado e troca de conta", async () => {
  let fail = true;
  const cards = Array.from({ length: 333 }, (_, i) => ({ id: String(i), deck_id: "selected" }));
  const queries: URL[] = [];
  mock.fetch.mockImplementation(async input => {
    const url = new URL(String(input));
    queries.push(url);
    if (url.pathname.endsWith("/flashcard_decks")) {
      return Response.json([{ id: "selected", name: url.searchParams.get("user_id") }]);
    }
    if (url.pathname.endsWith("/flashcard_deck_images")) return Response.json([]);
    if (fail) return Response.json({ code: "42501", message: "fixture error" }, { status: 403 });
    if (url.searchParams.get("user_id") === "eq.other-owner") return Response.json([]);
    const offset = Number(url.searchParams.get("offset"));
    return Response.json(cards.slice(offset, offset + Number(url.searchParams.get("limit"))));
  });
  const { result, rerender } = renderHook(() => useFlashcards("deck:selected"));
  await waitFor(() => expect(result.current.loadError).toBe("cards"));
  fail = false;
  await refreshFlashcards();
  await waitFor(() => expect(result.current.cards).toHaveLength(333));
  expect(queries.filter(url => url.pathname.endsWith("/flashcards")).every(
    url => url.searchParams.get("deck_id") === "eq.selected",
  )).toBe(true);
  mock.owner = "other-owner";
  rerender();
  expect(result.current.cards).toHaveLength(0);
  await waitFor(() => expect(result.current.decks[0]?.name).toBe("eq.other-owner"));
  expect(result.current.cards).toHaveLength(0);
  mock.owner = "test-owner";
});
