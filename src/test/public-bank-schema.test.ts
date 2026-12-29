// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchPublicExplanation,
  fetchPublicPage,
  fetchReadyReviewPage,
  insertPublicQuestions,
  pickSimulado,
} from "@/lib/public-bank";
import { parsePublicSearch } from "@/lib/public-query";
import { parseQuestionsJson } from "@/lib/json-import";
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
  it("envia o rótulo antigo e o destino canônico no filtro do Banco Público", async () => {
    transport.mockImplementation(async (input) =>
      Response.json(endpoint(input).pathname.endsWith("/user_answers") ? [] : [question]),
    );
    const filters = parsePublicSearch({
      area: ["Pneumologia"],
      subject: ["Doença pulmonar obstrutiva crônica"],
      search: "teste",
    });
    await fetchPublicPage(filters, { signal: new AbortController().signal });
    const url = endpoint(transport.mock.calls[0]![0]);
    expect(url.searchParams.get("area")).toContain("Pneumologia");
    expect(url.searchParams.get("subject")).toContain("Doença pulmonar obstrutiva crônica");
    expect(url.searchParams.get("subject")).toContain("DPOC");
    expect(url.searchParams.get("statement")).toContain("teste");
  });


  it("combina modalidades e aliases multiárea no mesmo OR sem ampliar outro par", async () => {
    transport.mockImplementation(async (input) =>
      Response.json(endpoint(input).pathname.endsWith("/user_answers") ? [] : [question]),
    );
    const filters = parsePublicSearch({
      area: ["Pediatria", "Pneumologia"], subject: ["Asma"], modalidade: ["acesso_direto"],
    });
    await fetchPublicPage(filters, { signal: new AbortController().signal });
    const url = endpoint(transport.mock.calls[0]![0]);
    expect(url.searchParams.get("area")).toContain("Pneumologia");
    expect(url.searchParams.get("subject")).toBeNull();
    expect(url.searchParams.get("or")).toContain('and(or(subject.in.("Asma"),and(area.eq."Pediatria",subject.eq."Asma na infância e adolescência")),or(modalidade.eq.acesso_direto))');
    expect(url.searchParams.get("or")).not.toContain('area.eq."Pneumologia",subject.eq."Asma na infância');
  });
  it("propaga os pares suplementares no RPC avançado e na seleção do simulado", async () => {
    transport.mockImplementation(async (input, init) => {
      const url = endpoint(input);
      if (url.pathname.endsWith("simulado_pick_ids")) return Response.json([]);
      if (url.pathname.endsWith("public_questions_page")) return Response.json({total:0, rows:[]});
      throw new Error("Unexpected request");
    });
    const filters = parsePublicSearch({area:["Pediatria","Pneumologia"],subject:["Asma"],status:"Respondidas"});
    await fetchPublicPage(filters);
    await pickSimulado(filters,10);
    for (const [,init] of transport.mock.calls) {
      const body=JSON.parse(String(init?.body));
      expect(body.p_filters.subject).toEqual(["Asma"]);
      expect(body.p_filters.area_subject_pairs).toEqual([{area:"Pediatria",subject:"Asma na infância e adolescência"}]);
    }
  });

  it("adia comentários fechados e carrega os modelos discursivos em uma consulta", async () => {
    const discursiveId = "00000000-0000-0000-0000-000000000002";
    const explanation = "Comentário original, com formatação.\n| A | B |";
    transport.mockImplementation(async (input) => {
      const url = endpoint(input);
      const projection = url.searchParams.get("select");
      if (url.pathname.endsWith("/user_answers")) return Response.json([]);
      if (projection === "id,explanation")
        return Response.json([{ id: discursiveId, explanation: "Modelo" }]);
      if (projection === "explanation") return Response.json({ explanation });
      expect(projection?.split(",")).not.toContain("explanation");
      return Response.json([question, { ...question, id: discursiveId, tipo: "discursiva" }]);
    });
    const signal = new AbortController().signal;
    const page = await fetchPublicPage(parsePublicSearch({}), {
      signal,
      deferComments: true,
      userId: "fixture",
    });
    expect(page.questions).toMatchObject([
      { explanationDeferred: true, explanation: null },
      { explanation: "Modelo" },
    ]);
    expect(transport).toHaveBeenCalledTimes(3);
    expect(await fetchPublicExplanation(question.id, signal)).toBe(explanation);
    expect(transport).toHaveBeenCalledTimes(4);
  });

  it("cancela a busca anterior sem iniciar uma consulta de respostas", async () => {
    const controller = new AbortController();
    transport.mockImplementationOnce(async (_input, init) => {
      expect(init?.signal).toBe(controller.signal);
      controller.abort();
      return Response.json([question]);
    });
    await expect(
      fetchPublicPage(parsePublicSearch({ search: "teste" }), {
        deferComments: true,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(transport).toHaveBeenCalledTimes(1);
  });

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

describe("importação com tags no Banco Público", () => {
  const file = [
    {
      enunciado: "Caso de asma",
      alternativas: ["a", "b"],
      resposta: "B",
      tags: ["  Crise   asmática ", "crise asmatica"],
    },
    { tipo: "discursiva", enunciado: "Explique o diagnóstico", tags: ["Diagnóstico diferencial"] },
    { enunciado: "Questão sem tag", alternativas: ["a", "b"], resposta: "B" },
  ];
  const parsed = () =>
    parseQuestionsJson(JSON.stringify(file), { publicTags: true }).map((q) => ({
      ...q,
      images: q.images ?? [],
      instituicao: null,
      ano: null,
    }));

  it("manda as tags ao INSERT junto das questões novas sem enviar IDs ou upsert", async () => {
    transport.mockImplementation(async (input, init) => {
      expect(endpoint(input).pathname).toBe("/rest/v1/public_questions");
      expect(init?.method).toBe("POST");
      const rows = JSON.parse(String(init?.body));
      expect(rows.map((row: { tags: string[] }) => row.tags)).toEqual([
        ["Crise asmática"],
        ["Diagnóstico diferencial"],
        [],
      ]);
      expect(rows[1].tipo).toBe("discursiva");
      expect(rows.every((row: object) => !("id" in row))).toBe(true);
      return new Response(null, { status: 201 });
    });
    await insertPublicQuestions(parsed());
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("não envia a coluna tags para um lote inteiramente sem tags", async () => {
    transport.mockImplementation(async (_input, init) => {
      expect(JSON.parse(String(init?.body))[0]).not.toHaveProperty("tags");
      return new Response(null, { status: 201 });
    });
    await insertPublicQuestions(parsed().slice(2));
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("não grava lote anterior se uma questão posterior tem tag inválida", async () => {
    const first = parsed()[0]!;
    await expect(
      insertPublicQuestions([
        ...Array.from({ length: 100 }, () => first),
        { ...first, tags: ["x".repeat(41)] },
      ]),
    ).rejects.toThrow(/Questão 101:.*1 a 40/);
    expect(transport).not.toHaveBeenCalled();
  });

  it("informa a indisponibilidade do esquema sem descartar tags e repetir o INSERT", async () => {
    transport.mockResolvedValue(
      Response.json(
        { code: "PGRST204", message: "Could not find the tags column in the schema cache" },
        { status: 400 },
      ),
    );
    await expect(insertPublicQuestions(parsed())).rejects.toThrow(PUBLIC_TAGS_UNAVAILABLE);
    expect(transport).toHaveBeenCalledTimes(1);
  });
});

it("busca exclusivamente os IDs da página de revisão, com respostas do dono e comentários sob demanda", async () => {
  const discursiveId = "00000000-0000-0000-0000-000000000002";
  const objectiveId = question.id;
  const ids = [discursiveId, objectiveId];
  const signal = new AbortController().signal;
  transport.mockImplementation(async (input) => {
    const url = endpoint(input);
    expect(url.pathname).not.toContain("/rpc/");
    if (url.pathname.endsWith("/user_answers")) {
      expect(url.searchParams.get("user_id")).toBe("eq.own-user");
      expect(url.searchParams.get("bank")).toBe("eq.public");
      expect(url.searchParams.get("question_id")).toBe(`in.(${ids.join(",")})`);
      return Response.json([
        {
          question_id: objectiveId,
          selected: "B",
          correct: false,
          answered_at: "2026-01-01T00:00:00Z",
          detail: { streak: 0 },
        },
      ]);
    }
    if (url.searchParams.get("select") === "id,explanation") {
      expect(url.searchParams.get("id")).toBe(`in.(${discursiveId})`);
      return Response.json([{ id: discursiveId, explanation: "Modelo" }]);
    }
    expect(url.searchParams.get("id")).toBe(`in.(${ids.join(",")})`);
    expect(url.searchParams.get("select")?.split(",")).not.toContain("explanation");
    return Response.json([question, { ...question, id: discursiveId, tipo: "discursiva" }]);
  });
  const page = await fetchReadyReviewPage(ids, 132, "own-user", signal, true);
  expect(page.total).toBe(132);
  expect(page.questions).toMatchObject([
    { id: discursiveId, explanation: "Modelo" },
    { id: objectiveId, explanationDeferred: true, explanation: null },
  ]);
  expect(page.attempts[objectiveId]).toMatchObject({ correct: false, streak: 0 });
  expect(transport).toHaveBeenCalledTimes(3);
});

it("fila pública vazia não dispara consultas", async () => {
  expect(await fetchReadyReviewPage([], 0, "own-user", new AbortController().signal, true)).toEqual(
    { questions: [], attempts: {}, total: 0 },
  );
  expect(transport).not.toHaveBeenCalled();
});
