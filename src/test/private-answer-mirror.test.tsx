import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { retryPrivateBank, useStore } from "@/lib/store";

// This fixture implements the legacy REST mirror only. Never inherit a deployed RPC endpoint.
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://private-bank.test");
});

const { transport, toastError, authEvents, userId, questionId, secondId } = vi.hoisted(() => ({
  transport: vi.fn<typeof fetch>(),
  toastError: vi.fn(),
  authEvents: {} as { emit?: (event: string, session: unknown) => void },
  userId: "10000000-0000-4000-8000-000000000001",
  questionId: "20000000-0000-4000-8000-000000000001",
  secondId: "20000000-0000-4000-8000-000000000002",
}));

vi.mock("sonner", () => ({ toast: { error: toastError } }));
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
        onAuthStateChange: (listen: (event: string, session: unknown) => void) => {
          authEvents.emit = listen;
          listen("INITIAL_SESSION", { user: { id: userId } });
        },
      },
    },
  };
});

afterEach(cleanup);

it("persiste respostas privadas e serializa a remoção do espelho com novas tentativas", async () => {
  const calls: {
    method: string;
    table: string;
    query: URLSearchParams;
    body: { attempt?: { at: number } | null } | null;
  }[] = [];
  let releaseMirror: () => void;
  const firstMirror = new Promise<Response>((resolve) => {
    releaseMirror = () => resolve(new Response(null, { status: 204 }));
  });
  let rejectNextPatch = false;

  transport.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").at(-1)!;
    const method = init?.method ?? "GET";
    if (method === "GET" && table === "questions") {
      return Response.json(
        [questionId, secondId].map((id) => ({
          id,
          source: "Teste",
          area: "Estudo",
          subject: "Fontes",
          statement: "Identifique a fonte.",
          options: [
            { letter: "A", text: "Fonte primária" },
            { letter: "B", text: "Sem fonte" },
          ],
          answer: "A",
          explanation: null,
          images: null,
          tags: [],
        })),
      );
    }
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    calls.push({ method, table, query: url.searchParams, body });
    if (method === "PATCH" && rejectNextPatch) {
      rejectNextPatch = false;
      return Response.json({ message: "falha simulada" }, { status: 403 });
    }
    if (method === "PATCH" && body?.attempt) return Response.json([{ id: questionId }]);
    if (method === "POST" && calls.length === 2) return firstMirror;
    return new Response(null, { status: 204 });
  });

  const { result } = renderHook(() => useStore());
  await waitFor(() => expect(result.current.bankStatus).toBe("ready"));
  const [question] = result.current.questions;
  if (!question) throw new Error("A questão de teste não foi carregada.");

  act(() => result.current.answer(question, "A", 900));
  expect(result.current.attempts[questionId]?.correct).toBe(true);
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[0]?.table).toBe("questions");
  expect(calls[1]?.query.get("on_conflict")).toBe("user_id,question_id,bank");
  expect(calls[1]?.body).toMatchObject({
    user_id: userId,
    question_id: questionId,
    bank: "private",
    selected: "A",
    correct: true,
    result: "acertou",
    answered_at: new Date(calls[0]?.body?.attempt?.at ?? NaN).toISOString(),
  });

  act(() => {
    result.current.reset([questionId]);
    result.current.answer(question, "B");
  });
  expect(result.current.attempts[questionId]?.selected).toBe("B");
  expect(calls).toHaveLength(2);
  releaseMirror!();
  await waitFor(() => expect(calls).toHaveLength(6));
  expect(calls.slice(2).map(({ method, table }) => [method, table])).toEqual([
    ["PATCH", "questions"],
    ["DELETE", "user_answers"],
    ["PATCH", "questions"],
    ["POST", "user_answers"],
  ]);
  expect(calls[2]?.body).toEqual({ attempt: null });
  expect(calls[3]?.query.get("question_id")).toBe(`in.(${questionId})`);
  expect(calls[5]?.body).toMatchObject({ selected: "B", correct: false, result: "errou" });

  rejectNextPatch = true;
  act(() => result.current.answer(question, "A"));
  await waitFor(() =>
    expect(toastError).toHaveBeenCalledWith("Não foi possível salvar a resposta no Meu Banco."),
  );
  expect(calls).toHaveLength(7);

  await act(async () => {
    await result.current.deleteQuestions([questionId]);
  });
  await act(async () => {
    await result.current.clearAll();
  });
  expect(result.current.questions).toEqual([]);
  expect(calls.slice(7).map(({ method, table }) => [method, table])).toEqual([
    ["DELETE", "questions"],
    ["DELETE", "user_answers"],
    ["DELETE", "questions"],
    ["DELETE", "user_answers"],
  ]);
  expect(calls[8]?.query.get("question_id")).toBe(`in.(${questionId})`);
  expect(calls[10]?.query.has("question_id")).toBe(false);
  for (const { method, table, query } of calls) {
    if (method !== "POST") expect(query.get("user_id")).toBe(`eq.${userId}`);
    if (method === "DELETE" && table === "user_answers")
      expect(query.get("bank")).toBe("eq.private");
  }
});

it("publica a sessão antes do Meu Banco e descarta a resposta da conta anterior", async () => {
  const first = { user: { id: "10000000-0000-4000-8000-000000000002" } };
  const second = { user: { id: "10000000-0000-4000-8000-000000000003" } };
  let finishFirst!: (response: Response) => void;
  const firstRequest = new Promise<Response>((resolve) => {
    finishFirst = resolve;
  });
  const privateReads = vi.fn();
  transport.mockImplementation(async (input, init) => {
    const account = new URL(String(input)).searchParams.get("user_id");
    privateReads(account, init?.signal);
    if (account === "eq." + first.user.id) return firstRequest;
    if (privateReads.mock.calls.length === 2)
      return Response.json({ message: "falha fictícia" }, { status: 403 });
    return Response.json([]);
  });

  const { result } = renderHook(() => useStore());
  act(() => authEvents.emit?.("SIGNED_IN", first));
  expect(result.current).toMatchObject({
    ready: true,
    session: first,
    bankStatus: "loading",
    questions: [],
  });
  await waitFor(() => expect(privateReads).toHaveBeenCalledTimes(1));
  act(() => authEvents.emit?.("SIGNED_IN", first));
  act(() => authEvents.emit?.("TOKEN_REFRESHED", first));
  expect(privateReads).toHaveBeenCalledTimes(1);

  act(() => authEvents.emit?.("SIGNED_IN", second));
  expect(result.current).toMatchObject({ session: second, bankStatus: "loading", questions: [] });
  await waitFor(() => expect(result.current.bankStatus).toBe("error"));
  expect(privateReads.mock.calls[0]?.[1]?.aborted).toBe(true);
  await act(async () => {
    finishFirst(Response.json([{ id: questionId }]));
    await firstRequest;
  });
  expect(result.current).toMatchObject({ session: second, bankStatus: "error", questions: [] });
  await act(retryPrivateBank);
  expect(result.current).toMatchObject({ session: second, bankStatus: "ready", questions: [] });

  act(() => authEvents.emit?.("SIGNED_OUT", null));
  expect(result.current).toMatchObject({ ready: true, session: null, questions: [] });
});
