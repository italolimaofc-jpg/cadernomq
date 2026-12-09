import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAllPublicSelectionIds } from "@/lib/public-bank";
import { parsePublicSearch } from "@/lib/public-query";

const request = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return { supabase: createClient("https://selection.test", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: request },
  }) };
});

const ids = Array.from({ length: 501 }, (_, index) => String(index + 1).padStart(4, "0"));
function fixture(input: RequestInfo | URL) {
  const url = new URL(String(input));
  const params = url.searchParams;
  if (url.pathname.endsWith("/user_answers")) {
    expect(params.get("user_id")).toBe("eq.user-id");
    expect(params.get("bank")).toBe("eq.public");
    return Response.json(params.has("question_id") ? [] : [
      { question_id: ids[0], correct: false, detail: {} },
      { question_id: ids[1], correct: true, detail: { streak: 1 } },
      { question_id: ids[500], correct: true, detail: { streak: 2 } },
    ]);
  }
  expect(params.get("select")).toBe("id");
  expect(params.get("area")).toBe("in.(Pediatria)");
  expect(params.get("subject")).toBe("in.(Asma)");
  expect(params.get("institution_filter")).toBe("in.(UFPE)");
  expect(params.get("ano")).toBe("in.(2025)");
  expect(params.get("statement")).toBe("ilike.%bronco%");
  const after = params.get("id")?.slice(3) ?? "";
  return Response.json(ids.filter(id => id > after).slice(0, Number(params.get("limit"))).map(id => ({ id })));
}

describe("busca de IDs de todas as páginas", () => {
  const filters = parsePublicSearch({ area: ["Pediatria"], subject: ["Asma"], banca: ["UFPE"], ano: ["2025"], search: "bronco" });
  const select = (status: typeof filters.status = "Todas") =>
    fetchAllPublicSelectionIds({ ...filters, status, goal: 2 }, "user-id", new AbortController().signal);
  beforeEach(() => {
    request.mockReset().mockImplementation(input => Promise.resolve(fixture(input)));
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
    request.mockImplementationOnce(input => Promise.resolve(fixture(input)));
    request.mockResolvedValueOnce(Response.json({ code: "XX000", message: "error" }, { status: 500 }));
    await expect(select()).rejects.toThrow("Não foi possível selecionar todos os resultados");
  });
});
