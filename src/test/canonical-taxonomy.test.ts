// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseTaxonomyV2,
  taxonomyIndex,
  TAXONOMY_V2_PATH,
  type TaxonomyV2,
} from "@/lib/canonical-taxonomy";
import { auditTaxonomyImport } from "@/lib/taxonomy-import-review";
import { studySlug } from "@/lib/study-navigation";
import { publicStudyQuestionFilters } from "@/lib/study-question-filters";
import { resolveMaterialLink } from "@/lib/study-material-link";
import { withLegacyPublicTopicPairs } from "@/lib/public-taxonomy";
import { parsePublicSearch } from "@/lib/public-query";

const uid = (n: number) => "12345678-1234-1234-1234-" + String(n).padStart(12, "0");
const fixture: TaxonomyV2 = {
  version: 2,
  manifestHash: "a".repeat(64),
  revision: 10957,
  facetHash: "b".repeat(64),
  areas: [
    { id: uid(1), nome: "Pediatria", slug: "pediatria", grupo_navegacao: "Clínica" },
    { id: uid(2), nome: "Ginecologia", slug: "ginecologia", grupo_navegacao: "Clínica" },
  ],
  assuntos: [
    { id: uid(3), area_id: uid(1), nome: "Asma na infância", slug: "asma-na-infancia" },
    { id: uid(4), area_id: uid(1), nome: "Bronquiolite", slug: "bronquiolite" },
    { id: uid(5), area_id: uid(2), nome: "Mama", slug: "mama" },
    { id: uid(6), area_id: uid(2), nome: "Vazio", slug: "vazio" },
  ],
  aliases: [{ area_anterior: "Pediatria", assunto_anterior: "Asma", assunto_id: uid(3) }],
  legados: [
    {
      id: uid(7),
      area: "Pediatria",
      assunto: "Asma",
      slug_area: "pediatria",
      slug_assunto: "asma",
    },
    {
      id: uid(8),
      area: "Clínica Médica",
      assunto: "Pediatria geral",
      slug_area: "clinica-medica",
      slug_assunto: "pediatria-geral",
    },
  ],
  destinos: [
    { legado_id: uid(7), assunto_id: uid(3) },
    { legado_id: uid(8), assunto_id: uid(3) },
    { legado_id: uid(8), assunto_id: uid(4) },
    { legado_id: uid(8), assunto_id: uid(6) },
  ],
  facetas: [
    { area: "Pediatria", assunto: "Asma na infância", quantidade: 8, canonico: true },
    { area: "Pediatria", assunto: "Asma", quantidade: 2, canonico: false },
    { area: "Pediatria", assunto: "Bronquiolite", quantidade: 5, canonico: true },
    { area: "Ginecologia", assunto: "Mama", quantidade: 1, canonico: true },
    { area: "Ginecologia", assunto: "Vazio", quantidade: 0, canonico: true },
  ],
};

describe("catálogo canônico v2", () => {
  it("projeta somente o contrato e rejeita vínculos inconsistentes", () => {
    const cat = parseTaxonomyV2({
      ...fixture,
      private_user_data: "segredo",
      areas: fixture.areas.map((a) => ({ ...a, content: "segredo" })),
    });
    expect(cat).toEqual(fixture);
    expect(() =>
      parseTaxonomyV2({
        ...fixture,
        assuntos: [...fixture.assuntos, { ...fixture.assuntos[0]!, area_id: uid(99) }],
      }),
    ).toThrow();
  });
  it("une alias exatos somente no mesmo par e não infere equivalência de destinos históricos", () => {
    const index = taxonomyIndex(fixture);
    expect(index.related({ area: "Pediatria", subject: "Asma" })).toEqual([
      { area: "Pediatria", subject: "Asma" },
      { area: "Pediatria", subject: "Asma na infância" },
    ]);
    expect(index.related({ area: "Pediatria", subject: "Asma na infância" })).toHaveLength(2);
    expect(index.related({ area: "Ginecologia", subject: "Asma" })).toHaveLength(1);
    expect(index.related({ area: "Clínica Médica", subject: "Pediatria geral" })).toEqual([
      { area: "Clínica Médica", subject: "Pediatria geral" },
    ]);
    expect(index.active.has(JSON.stringify(["Ginecologia", "Vazio"]))).toBe(false);
    expect(
      index
        .navigation(studySlug("Clínica Médica"), studySlug("Pediatria geral"), studySlug)
        .map((x) => x.subject),
    ).toEqual(["Asma na infância", "Bronquiolite"]);
    expect(publicStudyQuestionFilters({ area: "Pediatria", subject: "Asma" }, [], fixture)).toEqual(
      { area: ["Pediatria"], subject: ["Asma", "Asma na infância"] },
    );
    expect(publicStudyQuestionFilters({ area: "Pediatria", subject: "asma" }, [], fixture)).toEqual(
      { area: ["Pediatria"], subject: ["asma"] },
    );
  });
  it("mantém vínculos de materiais existentes e rejeita conversão ambígua", () => {
    const available = fixture.facetas
      .filter((f) => f.quantidade > 0)
      .map((f) => ({ kind: "subject", parent: f.area, value: f.assunto }));
    expect(resolveMaterialLink({ area: "Pediatria", subject: "Asma" }, available, fixture)).toEqual(
      { area: "Pediatria", subject: "Asma" },
    );
    expect(
      resolveMaterialLink(
        { area: "Pediatria", subject: "Asma" },
        available.filter((f) => f.value !== "Asma"),
        fixture,
      ),
    ).toEqual({ area: "Pediatria", subject: "Asma na infância" });
    expect(
      resolveMaterialLink(
        { area: "Clínica Médica", subject: "Pediatria geral" },
        available,
        fixture,
      ),
    ).toBeNull();
    expect(
      resolveMaterialLink({ area: "Pediatria", subject: "asma" }, available, fixture),
    ).toBeNull();
  });
  it("distingue registros pendentes do mesmo assunto e conserva campos brutos", () => {
    const original = [
      {
        area: "Pediatria",
        subject: "Asma",
        statement: "A",
        images: ["x"],
        gabarito: "B",
        dados_adicionais: { ok: true },
      },
      { area: "Pediatria", subject: "Asma", statement: "B" },
      { area: "Pediatria", subject: "Asma na infância", statement: "C" },
      { area: "Clínica Médica", subject: "Pediatria geral", statement: "D" },
      { area: "Outra", subject: "Incerto", statement: "E" },
    ];
    const report = auditTaxonomyImport(JSON.stringify({ questions: original }), original, fixture);
    expect(report.pending).toHaveLength(4);
    expect(report.accepted).toBe(1);
    expect(report.pending[0]?.entityId).toBe(report.pending[1]?.entityId);
    expect(new Set(report.pending.map((r) => r.reviewId)).size).toBe(4);
    expect(report.pending.map((r) => r.raw)).toEqual([
      original[0],
      original[1],
      original[3],
      original[4],
    ]);
    expect(report.pending[0]?.original).toEqual({ area: "Pediatria", subject: "Asma" });
    expect(report.pending[2]?.kind).toBe("legacy");
    expect(report.pending[2]?.suggestions).toHaveLength(3);
    expect(report.pending[3]?.kind).toBe("unknown");
    expect(auditTaxonomyImport(JSON.stringify(original), original, fixture).pending).toEqual(
      report.pending,
    );
  });
  it("multifiltros acrescentam somente pares exatos sem ampliar para outras áreas", () => {
    const selected = parsePublicSearch({ area: ["Pediatria", "Pneumologia"], subject: ["Asma"] });
    const expanded = withLegacyPublicTopicPairs(selected);
    expect(expanded.subject).toEqual(["Asma"]);
    expect(expanded.area_subject_pairs).toEqual([
      { area: "Pediatria", subject: "Asma na infância e adolescência" },
    ]);
    expect(
      withLegacyPublicTopicPairs({
        ...selected,
        subject: ["Asma", "Asma na infância e adolescência"],
      }).area_subject_pairs,
    ).toBeUndefined();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.useRealTimers();
});
describe("entrada HTTP do catálogo v2", () => {
  const setup = async (fetcher: typeof fetch) => {
    vi.stubEnv("SUPABASE_URL", "https://example.invalid");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    vi.stubGlobal("fetch", fetcher);
    const { default: server } = await import("../server");
    return (path = TAXONOMY_V2_PATH, init?: RequestInit) =>
      server.fetch(new Request("https://caderno.invalid" + path, init), {}, {});
  };
  it("usa RPC pública, sem dados privados; HEAD/ETag e versão leve", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const remote = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("taxonomy_version_v2"))
        return Response.json({
          version: 2,
          manifestHash: fixture.manifestHash,
          facetHash: fixture.facetHash,
          revision: 10958,
        });
      return Response.json({
        ...fixture,
        secret: "not public",
        legados: fixture.legados.map((l) => ({ ...l, protected: "privado" })),
      });
    });
    const request = await setup(remote as typeof fetch);
    const first = await request();
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual(fixture);
    expect(String(remote.mock.calls[0]?.[0])).toContain("/rpc/caderno_public_taxonomy_v2");
    const etag = first.headers.get("ETag")!;
    expect((await request(TAXONOMY_V2_PATH, { method: "HEAD" })).headers.get("ETag")).toBe(etag);
    expect(
      (await request(TAXONOMY_V2_PATH, { headers: { "If-None-Match": "W/" + etag } })).status,
    ).toBe(304);
    expect(remote).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_001);
    const renewed = await request();
    expect((await renewed.json()).revision).toBe(10958);
    expect(renewed.headers.get("ETag")).not.toBe(etag);
    expect(String(remote.mock.calls[1]?.[0])).toContain("/rpc/caderno_public_taxonomy_version_v2");
    expect(remote).toHaveBeenCalledTimes(2);
    expect((await request(TAXONOMY_V2_PATH, { method: "POST" })).status).toBe(405);
  });
  it("mantém contrato v1 e explicita fallback sem inventar IDs v2", async () => {
    const remote = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("caderno_public_catalog")
        ? Response.json([{ parent: "Pediatria", value: "Ativo" }])
        : new Response("not found", { status: 404 }),
    );
    const request = await setup(remote as typeof fetch);
    const v2 = await request();
    expect(v2.status).toBe(503);
    expect(await v2.json()).toEqual({ version: 2, available: false, fallback: "/api/catalogo" });
    const old = await request("/api/catalogo");
    expect(old.status).toBe(200);
    expect(Object.keys(await old.json())).toEqual(["versao", "areas", "instituicoes"]);
  });
});
