import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePublicHighlights } from "@/lib/public-highlights";
import { fetchPrivateQuestionPage, useStore } from "@/lib/store";
import { pendingPrivateHighlights } from "@/lib/private-highlight-queue";

const { authEvents, transport } = vi.hoisted(() => ({
  authEvents: {} as { emit?: (event: string, session: unknown) => void },
  transport: vi.fn<typeof fetch>(),
}));

vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient("https://private-bank.test", "fixture-key", {
    global: { fetch: transport },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    supabase: {
      from: client.from.bind(client),
      auth: {
        onAuthStateChange: (emit: NonNullable<typeof authEvents.emit>) => {
          authEvents.emit = emit;
          emit("INITIAL_SESSION", null);
        },
        getSession: async () => ({ data: { session: null }, error: null }),
      },
    },
  };
});

const alice = "10000000-0000-4000-8000-000000000001";
const bob = "10000000-0000-4000-8000-000000000002";
const id = "20000000-0000-4000-8000-000000000001";
const legacy = ["s:0:8"];
const green = ["s:0:8:green"];
const blue = ["A:0:5:blue"];

function signIn(userId: string | null) {
  act(() =>
    authEvents.emit?.(
      userId ? "SIGNED_IN" : "SIGNED_OUT",
      userId ? { user: { id: userId } } : null,
    ),
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

it("compartilha grifos públicos entre telas e só vincula o acervo antigo à conta que solicitou", () => {
  const saved = JSON.stringify({ [id]: legacy });
  localStorage.setItem("public-highlights", saved);
  const bank = renderHook(({ owner }) => usePublicHighlights(owner, true), {
    initialProps: { owner: alice },
  });
  const notebook = renderHook(() => usePublicHighlights(alice));
  const otherUser = renderHook(() => usePublicHighlights(bob, true));
  expect(bank.result.current.hasLegacy).toBe(true);
  expect(otherUser.result.current.highlights[id]).toBeUndefined();
  expect(notebook.result.current.highlights[id]).toBeUndefined();

  act(() => bank.result.current.importLegacy());
  expect(notebook.result.current.highlights[id]).toEqual(legacy);
  expect(otherUser.result.current.highlights[id]).toBeUndefined();
  expect(otherUser.result.current.hasLegacy).toBe(false);
  expect(localStorage.getItem("public-highlights")).toBe(saved);

  act(() => notebook.result.current.setHighlights(id, blue));
  expect(bank.result.current.highlights[id]).toEqual(blue);
  bank.rerender({ owner: bob });
  expect(bank.result.current.highlights[id]).toBeUndefined();
  bank.rerender({ owner: alice });
  expect(bank.result.current.highlights[id]).toEqual(blue);
  act(() => bank.result.current.setHighlights(id, []));
  expect(notebook.result.current.highlights[id]).toBeUndefined();
});

it("carrega os grifos privados da página do caderno e retoma a fila offline por conta", async () => {
  const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
  let stored = legacy;
  const writes: { owner: string | null; id: string | null; list: string[] }[] = [];
  let releaseFirst!: (value: Response) => void;
  const firstWrite = new Promise<Response>((resolve) => {
    releaseFirst = resolve;
  });
  transport.mockImplementation(async (input, init) => {
    const { searchParams } = new URL(String(input));
    if (init?.method === "PATCH") {
      const list: string[] = JSON.parse(String(init.body)).highlights;
      writes.push({ owner: searchParams.get("user_id"), id: searchParams.get("id"), list });
      const result = writes.length === 1 ? await firstWrite : new Response(null, { status: 204 });
      stored = list;
      return result;
    }
    expect(searchParams.get("user_id")).toBe(`eq.${alice}`);
    if (searchParams.has("id")) expect(searchParams.get("select")).toContain("highlights");
    else expect(searchParams.get("select")).toBe("*");
    return Response.json([
      {
        id,
        source: "Teste",
        area: "Estudo",
        subject: "Fontes",
        statement: "Pergunta de exemplo",
        options: [],
        images: [],
        highlights: stored,
      },
    ]);
  });

  const notebook = renderHook(() => useStore(false));
  signIn(alice);
  const [row] = await fetchPrivateQuestionPage(alice, [id], new AbortController().signal);
  expect(row?.highlights).toEqual(legacy);
  const previousAccountWrite = notebook.result.current.setHighlights;
  act(() => notebook.result.current.setHighlights(id, green));
  expect(pendingPrivateHighlights(alice)[id]).toEqual(green);
  expect(writes).toHaveLength(0);

  signIn(bob);
  act(() => previousAccountWrite(id, blue));
  expect(notebook.result.current.highlights[id]).toBeUndefined();
  expect(pendingPrivateHighlights(bob)[id]).toBeUndefined();
  signIn(alice);
  expect(notebook.result.current.highlights[id]).toEqual(green);
  const bank = renderHook(() => useStore());
  await waitFor(() => expect(bank.result.current.bankStatus).toBe("ready"));
  expect(bank.result.current.highlights[id]).toEqual(green);

  online.mockReturnValue(true);
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(writes).toHaveLength(1));
  act(() => notebook.result.current.setHighlights(id, []));
  releaseFirst(new Response(null, { status: 204 }));
  await waitFor(() => expect(pendingPrivateHighlights(alice)[id]).toBeUndefined());
  expect(writes).toEqual([
    { owner: `eq.${alice}`, id: `eq.${id}`, list: green },
    { owner: `eq.${alice}`, id: `eq.${id}`, list: [] },
  ]);
  expect(notebook.result.current.highlights[id]).toEqual([]);
  signIn(null);
  signIn(alice);
  await waitFor(() => expect(bank.result.current.bankStatus).toBe("ready"));
  expect(bank.result.current.highlights[id] ?? []).toEqual([]);
});
