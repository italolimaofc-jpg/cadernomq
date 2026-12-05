import { describe, expect, it } from "vitest";
import server from "../server";
import { CAMINHO_CATALOGO } from "../lib/catalogo-oficial.server";

const solicitar = (init?: RequestInit) =>
  server.fetch(new Request(`https://caderno.example${CAMINHO_CATALOGO}`, init), {}, {});

describe("catálogo oficial", () => {
  it("serve apenas a taxonomia aprovada, sem depender de sessão ou banco", async () => {
    const resposta = await solicitar();
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get("Content-Type")).toMatch(/application\/json/);
    const catalogo = await resposta.json();
    expect(Object.keys(catalogo)).toEqual(["versao", "areas", "instituicoes"]);
    expect(catalogo.versao).toBe(1);
    expect(catalogo.areas).toHaveLength(4);
    for (const area of catalogo.areas) {
      expect(Object.keys(area)).toEqual(["nome", "aliases", "assuntos"]);
      for (const assunto of area.assuntos)
        expect(Object.keys(assunto)).toEqual(["nome", "aliases"]);
    }
    expect(catalogo.instituicoes).toContainEqual({ nome: "UNICAMP", aliases: ["Unicamp"] });
    expect(
      catalogo.instituicoes.some(({ aliases }: { aliases: string[] }) =>
        aliases.includes("ENARE / ENAMED"),
      ),
    ).toBe(false);
  });

  it("responde 304 ao ETag conhecido, inclusive em acesso entre origens", async () => {
    const anterior = await solicitar();
    const etag = anterior.headers.get("ETag")!;
    expect(etag).toMatch(/^"[a-f0-9]{64}"$/);
    const revalidado = await solicitar({ headers: { "If-None-Match": `"antigo", W/${etag}` } });
    expect(revalidado.status).toBe(304);
    expect(await revalidado.text()).toBe("");
    expect(revalidado.headers.get("ETag")).toBe(etag);
    expect(revalidado.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(revalidado.headers.get("Access-Control-Expose-Headers")).toBe("ETag");
    const viaHead = await solicitar({ method: "HEAD" });
    expect(viaHead.headers.get("ETag")).toBe(etag);
    expect(await viaHead.text()).toBe("");
  });

  it("aceita o preflight de leitura e rejeita escrita", async () => {
    const preflight = await solicitar({ method: "OPTIONS" });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Headers")).toBe("If-None-Match");
    expect((await solicitar({ method: "POST" })).status).toBe(405);
  });
});
