import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import {
  fetchAllPublicSelectionIds,
  fetchPublicNavigation,
  updatePublicNavigationAfterAnswer,
} from "@/lib/public-bank";
import { QueryClient } from "@tanstack/react-query";
import { parsePublicSearch } from "@/lib/public-query";

const request = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return {
    supabase: createClient("https://selection.test", "test-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: request },
    }),
  };
});

describe("navegação das questões filtradas", () => {
  const ordered = [...ids].reverse();
  const answerRows = [
    { question_id: ids[0], correct: false, streak: null },
    { question_id: ids[1], correct: true, streak: "1" },
    { question_id: ids[2], correct: false, streak: null },
  ];
  const load = (options: Parameters<typeof parsePublicSearch>[0]) =>
    fetchPublicNavigation(parsePublicSearch(options), "user-id", new AbortController().signal);

  beforeEach(() => {
    request.mockReset().mockImplementation(async (input) => {
      const url = new URL(String(input));
      const params = url.searchParams;
      if (url.pathname.endsWith("/rpc/public_question_navigation_index")) {
        // Simulate the previous schema during rolling deployment.
        return Response.json({ code: "PGRST202", message: "Missing function" }, { status: 404 });
      }
      if (url.pathname.endsWith("/user_answers")) {
        expect(params.get("user_id")).toBe("eq.user-id");
        expect(params.get("bank")).toBe("eq.public");
        expect(params.get("select")).toBe("question_id,correct,streak:detail->>streak");
        if (params.has("question_id")) return Response.json([]);
        const streak = params.get("detail->streak");
        return Response.json(
          streak === "is.null"
            ? answerRows.slice(0, 1)
            : streak === "not.is.null"
              ? answerRows.slice(1)
              : answerRows,
        );
      }
      expect(params.get("select")).toBe("id");
      const offset = Number(params.get("offset"));
      const page = ordered.slice(offset, offset + Number(params.get("limit")));
      return Response.json(
        page.map((id) => ({ id })),
        {
          headers: { "content-range": `${offset}-${offset + page.length - 1}/${ordered.length}` },
        },
      );
    });
  });

  it("lê apenas IDs na ordem paginada e inclui respostas fora da página atual", async () => {
    const result = await load({ page: 9, sort: "ano-asc" });
    expect(result.map((row) => row.id)).toEqual(ordered);
    expect(result.at(-1)).toEqual({ id: ids[0], correct: false });
    expect(
      request.mock.calls.some(([url]) => new URL(String(url)).searchParams.get("offset") === "500"),
    ).toBe(true);
    expect(
      request.mock.calls.some(([url]) =>
        new URL(String(url)).searchParams.get("order")?.startsWith("ano.asc"),
      ),
    ).toBe(true);
  });

  it("usa a ordenação indexável por criação e mantém o desempate por ID no fallback", async () => {
    await load({ sort: "padrao" });
    const url = request.mock.calls
      .map(([url]) => new URL(String(url)))
      .find((url) => url.pathname.endsWith("/public_questions"))!;
    expect(url.searchParams.get("order")).toBe("created_at.desc,id.asc");
  });

  it("lê o índice compacto em páginas e não carrega o histórico separado", async () => {
    const compact = Array.from({ length: 10_001 }, (_, i) => [
      String(i),
      i % 3 === 0 ? false : null,
    ]);
    request.mockReset().mockImplementation(async (input, init) => {
      expect(new URL(String(input)).pathname).toContain("/rpc/public_question_navigation_index");
      const args = JSON.parse(String(init?.body));
      expect(args.p_user_id).toBe("user-id");
      expect(args.p_limit).toBe(50_000);
      return Response.json(compact.slice(args.p_offset, args.p_offset + 10_000));
    });
    const result = await load({});
    expect(result).toHaveLength(10_001);
    expect(result[0]).toEqual({ id: "0", correct: false });
    expect(result[1]).toEqual({ id: "1", correct: undefined });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("downloads all compact entries in one request on the upgraded server", async () => {
    const rows = Array.from({ length: 49_999 }, (_, i) => [String(i), i % 2 === 0 ? true : null]);
    request.mockReset().mockResolvedValueOnce(Response.json(rows));
    expect(await load({})).toHaveLength(49_999);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("não usa o fallback para falhas reais ou respostas parciais", async () => {
    request
      .mockReset()
      .mockResolvedValueOnce(Response.json({ code: "XX000", message: "Falha" }, { status: 500 }));
    await expect(load({})).rejects.toMatchObject({ code: "XX000" });
    expect(request).toHaveBeenCalledTimes(1);
    request.mockReset().mockResolvedValueOnce(
      Response.json([
        ["1", null],
        ["1", false],
      ]),
    );
    await expect(load({})).rejects.toThrow("O índice mudou");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("ordena por resposta e mantém a mesma sequência aleatória do banco", async () => {
    const result = await load({ sort: "resp" });
    expect(result.slice(-3).map((row) => row.id)).toEqual(ordered.slice(-3));
    expect(result[0]?.correct).toBeUndefined();
    const seed = "ordenação de teste";
    const hash = (id: string) =>
      createHash("md5")
        .update(id + seed)
        .digest("hex");
    const shuffled = await load({ sort: "random", seed });
    expect(shuffled.map((row) => row.id)).toEqual(
      [...ordered].sort((a, b) => hash(a).localeCompare(hash(b))),
    );
  });

  it("distingue uma sequência ausente de uma sequência nula no filtro de revisão", async () => {
    const rows = await load({ status: "review", goal: 2 });
    expect(rows.map((row) => row.id)).toEqual([ids[1], ids[0]]);
  });
});

const ids = Array.from({ length: 501 }, (_, index) => String(index + 1).padStart(4, "0"));
function fixture(input: RequestInfo | URL) {
  const url = new URL(String(input));
  const params = url.searchParams;
  if (url.pathname.endsWith("/user_answers")) {
    expect(params.get("user_id")).toBe("eq.user-id");
    expect(params.get("bank")).toBe("eq.public");
    return Response.json(
      params.has("question_id")
        ? []
        : [
            { question_id: ids[0], correct: false, detail: {} },
            { question_id: ids[1], correct: true, detail: { streak: 1 } },
            { question_id: ids[500], correct: true, detail: { streak: 2 } },
          ],
    );
  }
  expect(params.get("select")).toBe("id");
  expect(params.get("area")).toBe("in.(Pediatria)");
  expect(params.get("subject")).toBe("in.(Asma,Asma na infância e adolescência)");
  expect(params.get("institution_filter")).toBe("in.(UFPE)");
  expect(params.get("ano")).toBe("in.(2025)");
  expect(params.get("statement")).toBe("ilike.%bronco%");
  const after = params.get("id")?.slice(3) ?? "";
  return Response.json(
    ids
      .filter((id) => id > after)
      .slice(0, Number(params.get("limit")))
      .map((id) => ({ id })),
  );
}

describe("busca de IDs de todas as páginas", () => {
  const filters = parsePublicSearch({
    area: ["Pediatria"],
    subject: ["Asma"],
    banca: ["UFPE"],
    ano: ["2025"],
    search: "bronco",
  });
  const select = (status: typeof filters.status = "Todas") =>
    fetchAllPublicSelectionIds(
      { ...filters, status, goal: 2 },
      "user-id",
      new AbortController().signal,
    );
  beforeEach(() => {
    request.mockReset().mockImplementation((input) => Promise.resolve(fixture(input)));
  });

  it("lê somente IDs em lotes e não consulta respostas sem filtro por desempenho", async () => {
    await expect(select()).resolves.toEqual(ids);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("aplica status usando as respostas públicas da conta", async () => {
    await expect(select("Erradas")).resolves.toEqual([ids[0]]);
    await expect(select("Acertadas")).resolves.toEqual([ids[1], ids[500]]);
    await expect(select("Respondidas")).resolves.toEqual([ids[0], ids[1], ids[500]]);
    await expect(select("Não respondidas")).resolves.toEqual(ids.slice(2, 500));
    await expect(select("review")).resolves.toEqual([ids[0], ids[1]]);
  });

  it("evita aplicar uma seleção parcial se falhar uma página", async () => {
    request.mockImplementationOnce((input) => Promise.resolve(fixture(input)));
    request.mockResolvedValueOnce(
      Response.json({ code: "XX000", message: "error" }, { status: 500 }),
    );
    await expect(select()).rejects.toThrow("Não foi possível selecionar todos os resultados");
  });
});

it("atualiza a navegação estável somente após confirmação e invalida as ordens dependentes da resposta", () => {
  const client = new QueryClient();
  const mine = ["public-navigation", "user-id", parsePublicSearch({})] as const;
  const other = ["public-navigation", "other", parsePublicSearch({})] as const;
  const sorted = ["public-navigation", "user-id", parsePublicSearch({ sort: "resp" })] as const;
  const wrong = ["public-navigation", "user-id", parsePublicSearch({ status: "Erradas" })] as const;
  const initial = [
    { id: "a", correct: undefined },
    { id: "b", correct: false },
  ];
  for (const key of [mine, other, sorted, wrong]) client.setQueryData(key, initial);
  updatePublicNavigationAfterAnswer(client, "user-id", "a", true);
  expect(client.getQueryData(mine)).toEqual([
    { id: "a", correct: true },
    { id: "b", correct: false },
  ]);
  expect(client.getQueryData(other)).toEqual(initial);
  expect(client.getQueryData(sorted)).toEqual(initial);
  expect(client.getQueryState(sorted)?.isInvalidated).toBe(true);
  expect(client.getQueryState(wrong)?.isInvalidated).toBe(true);
  expect(client.getQueryState(mine)?.isInvalidated).toBe(true);
  expect(client.getQueryState(other)?.isInvalidated).toBe(false);
});
