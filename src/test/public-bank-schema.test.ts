// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPublicPage, pickSimulado } from "@/lib/public-bank";
import { parsePublicSearch } from "@/lib/public-query";
import { PUBLIC_TAGS_UNAVAILABLE } from "@/lib/public-tags";

const transport = vi.hoisted(() => vi.fn<typeof fetch>());

vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return {
    supabase: createClient("https://db.example.org", "fixture-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: transport },
    }),
  };
});

const question = {
  id: "00000000-0000-0000-0000-000000000001",
  area: "Pediatria",
  subject: "ITU",
  statement: "Questão de teste",
  options: [],
  answer: "A",
  tipo: "fechada",
};
const tags = ["Infecções"];
const endpoint = (input: Parameters<typeof fetch>[0]) =>
  new URL(input instanceof Request ? input.url : input.toString());

beforeEach(() => {
  transport.mockReset();
});

describe("Banco Público durante a atualização do banco de dados", () => {
  it("carrega a página e o total no esquema anterior sem solicitar a coluna tags", async () => {
    transport.mockImplementation(async (input) => {
      const url = endpoint(input);
      if (url.pathname.endsWith("/user_answers")) return Response.json([]);
      if (url.searchParams.get("select") !== "*")
        return Response.json(
          { code: "42703", message: "column public_questions.tags does not exist" },
          { status: 400 },
        );
      expect(url.searchParams.get("limit")).toBe("25");
      return Response.json([question], { headers: { "content-range": "0-0/5535" } });
    });

    expect(await fetchPublicPage(parsePublicSearch({}))).toMatchObject({
      total: 5535,
      questions: [{ id: question.id, tags: [] }],
    });
  });

  it("mantém o filtro e os rótulos no esquema com tags", async () => {
    transport.mockImplementation(async (input) => {
      const url = endpoint(input);
      if (url.pathname.endsWith("/user_answers")) return Response.json([]);
      expect(url.searchParams.get("tag_keys")).toBe('cs.{"infeccoes"}');
      return Response.json([{ ...question, tags }], { headers: { "content-range": "0-0/1" } });
    });
    expect(await fetchPublicPage(parsePublicSearch({ tags }))).toMatchObject({
      total: 1,
      questions: [{ id: question.id, tags }],
    });
  });

  it("informa que as tags estão indisponíveis antes de consultar com filtros no esquema anterior", async () => {
    transport.mockImplementation(async (input) => {
      if (endpoint(input).pathname.endsWith("/search_public_tags")) {
        return Response.json(
          {
            code: "PGRST202",
            message: "Could not find the function public.search_public_tags in the schema cache",
          },
          { status: 404 },
        );
      }
      return Response.json(
        { code: "42703", message: "column public_questions.tag_keys does not exist" },
        { status: 400 },
      );
    });

    await expect(fetchPublicPage(parsePublicSearch({ tags }))).rejects.toThrow(
      PUBLIC_TAGS_UNAVAILABLE,
    );
    await expect(fetchPublicPage(parsePublicSearch({ tags, status: "Erradas" }))).rejects.toThrow(
      PUBLIC_TAGS_UNAVAILABLE,
    );
    await expect(pickSimulado(parsePublicSearch({ tags }), 5)).rejects.toThrow(
      PUBLIC_TAGS_UNAVAILABLE,
    );

    const paths = transport.mock.calls.map(([input]) => endpoint(input).pathname);
    expect(paths).toEqual([
      "/rest/v1/public_questions",
      "/rest/v1/rpc/search_public_tags",
      "/rest/v1/rpc/search_public_tags",
    ]);
  });
});
