// @vitest-environment node
import { expect, it, vi } from "vitest";
const M = vi.hoisted(() => ({ fetch: vi.fn(), owner: "10000000-0000-4000-8000-000000000001" }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient("https://fixture.invalid", "fake", {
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
  readBulkDecks,
  executeBulkDecks,
  deckPatch,
  type BulkDeck,
} from "@/lib/flashcard-deck-bulk";
const row = (i: number): BulkDeck => ({
  id: "10000000-0000-4000-8000-" + String(i + 10).padStart(12, "0"),
  name: "Curso::Clínica::Asma",
  area: "Clínica",
  subject: "Asma",
  description: null,
});
it("pagina mais de 200 baralhos, com proprietário e privacidade explícitos", async () => {
  const rows = Array.from({ length: 205 }, (_, i) => row(i));
  const calls: URL[] = [];
  M.fetch.mockImplementation(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    expect(url.hostname).toBe("fixture.invalid");
    expect(url.searchParams.get("user_id")).toBe("eq." + M.owner);
    expect(url.searchParams.get("is_public")).toBe("eq.false");
    const last = url.searchParams.get("id")?.slice(3);
    return new Response(JSON.stringify(rows.filter((r) => !last || r.id > last).slice(0, 200)), {
      headers: { "content-type": "application/json" },
    });
  });
  expect(await readBulkDecks(M.owner)).toEqual(rows);
  expect(calls).toHaveLength(2);
});
it("encurta títulos sem fundir IDs e altera apenas metadados selecionados", async () => {
  const rows = [row(0), row(1)],
    requests: { url: URL; method: string; body: unknown }[] = [];
  M.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push({ url, method: String(init?.method), body: JSON.parse(String(init?.body)) });
    expect(url.searchParams.get("user_id")).toBe("eq." + M.owner);
    expect(url.searchParams.get("is_public")).toBe("eq.false");
    expect(url.searchParams.get("id")).toBe("in.(" + rows.map((r) => r.id).join(",") + ")");
    return new Response(JSON.stringify(rows.map((r) => ({ id: r.id }))), {
      headers: { "content-type": "application/json" },
    });
  });
  expect(deckPatch(rows[0]!, { shortTitle: true })).toEqual({ name: "Asma" });
  const res = await executeBulkDecks(M.owner, rows, { kind: "edit", edit: { shortTitle: true } });
  expect(res.confirmed).toEqual(rows.map((r) => r.id));
  expect(requests).toHaveLength(1);
  expect(requests[0]!.method).toBe("PATCH");
  expect(requests[0]!.body).toEqual({ name: "Asma" });
});
it("limita exclusão a IDs privados expressos, para diante de uma confirmação parcial", async () => {
  const rows = Array.from({ length: 22 }, (_, i) => row(i));
  let calls = 0;
  M.fetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls++;
    const url = new URL(String(input));
    expect(init?.method).toBe("DELETE");
    expect(url.searchParams.get("user_id")).toBe("eq." + M.owner);
    expect(url.searchParams.get("is_public")).toBe("eq.false");
    expect(url.searchParams.get("id")).toBe(
      "in.(" +
        rows
          .slice(0, 10)
          .map((r) => r.id)
          .join(",") +
        ")",
    );
    return new Response(JSON.stringify(rows.slice(0, 9).map((r) => ({ id: r.id }))), {
      headers: { "content-type": "application/json" },
    });
  });
  const res = await executeBulkDecks(M.owner, rows, { kind: "delete" });
  expect(calls).toBe(1);
  expect(res.confirmed).toHaveLength(9);
  expect(res.remaining).toHaveLength(13);
  expect(res.error).toBeTruthy();
});
