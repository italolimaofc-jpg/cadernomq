// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { resposta } = vi.hoisted(() => ({ resposta: vi.fn() }));
vi.mock("../lib/catalogo-publico.server", () => ({ buscarParesPublicos: resposta }));

const preparar = async () => {
  const { default: server } = await import("../server");
  return (init?: RequestInit) => server.fetch(new Request("https://caderno.example/api/catalogo", init), {}, {});
};
const falha = () => resposta.mockRejectedValue(new Error("offline"));

beforeEach(() => { vi.clearAllMocks(); vi.resetModules(); });
afterEach(() => vi.useRealTimers());

describe("catálogo oficial", () => {
  it("lê pares de áreas e assuntos oficiais sem expor contagens, questões ou dados de usuário", async () => {
    resposta.mockResolvedValue([
      { parent: "Pediatria", value: "ITU", n: 43, segredo: "enunciado" },
      { parent: "Pediatria", value: "Infecções do trato urinário (ITU)" },
      { parent: "Endocrinologia", value: "Diabetes mellitus" },
    ]);
    const solicitar = await preparar();
    const res = await solicitar();
    expect(res.headers.get("X-Catalogo-Fonte")).toBe("banco");
    expect(resposta).toHaveBeenCalledTimes(1);
    expect(resposta).toHaveBeenCalledWith();
    const cat = await res.json();
    expect(Object.keys(cat)).toEqual(["versao", "areas", "instituicoes"]);
    expect(cat.areas).toEqual([
      { nome: "Endocrinologia", aliases: [], assuntos: [{ nome: "Diabetes mellitus", aliases: [] }] },
      { nome: "Pediatria", aliases: [], assuntos: [{ nome: "Infecções do trato urinário (ITU)", aliases: ["ITU"] }] },
    ]);
  });

  it("usa o catálogo completo de reserva quando não há acesso ao banco", async () => {
    falha();
    const solicitar = await preparar(), res = await solicitar();
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Catalogo-Fonte")).toBe("snapshot");
    const cat = await res.json();
    expect(cat.areas).toHaveLength(7);
    expect(cat.areas.flatMap((a: { assuntos: unknown[] }) => a.assuntos)).toHaveLength(121);
    expect(cat.instituicoes).toContainEqual({ nome: "UNICAMP", aliases: ["Unicamp"] });
  });

  it("revalida pelo ETag e troca de versão só após a janela de cache", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    resposta.mockResolvedValue([{ parent: "Cardiologia", value: "Semiologia Cardíaca" }]);
    const solicitar = await preparar();
    const etag = (await solicitar()).headers.get("ETag")!;
    const revalidado = await solicitar({ headers: { "If-None-Match": "W/" + etag } });
    expect(revalidado.status).toBe(304);
    expect(revalidado.headers.get("Access-Control-Expose-Headers")).toBe("ETag, X-Catalogo-Fonte");
    expect(resposta).toHaveBeenCalledTimes(1);
    const head = await solicitar({ method: "HEAD" });
    expect(await head.text()).toBe("");
    expect(head.headers.get("ETag")).toBe(etag);
    vi.advanceTimersByTime(300_001);
    resposta.mockResolvedValue([{ parent: "Cardiologia", value: "Outro assunto" }]);
    expect((await solicitar()).headers.get("ETag")).not.toBe(etag);
    expect(resposta).toHaveBeenCalledTimes(2);
  });

  it("aceita o preflight de leitura e rejeita escrita sem consultar o banco", async () => {
    const solicitar = await preparar();
    const preflight = await solicitar({ method: "OPTIONS" });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Headers")).toBe("If-None-Match");
    expect((await solicitar({ method: "POST" })).status).toBe(405);
    expect(resposta).not.toHaveBeenCalled();
  });
});
