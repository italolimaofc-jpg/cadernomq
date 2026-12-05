import { supabaseAdmin } from "../integrations/supabase/client.server";
import snapshot from "./catalogo-oficial.json";

export const CAMINHO_CATALOGO = "/api/catalogo";
type Rotulo = { nome: string; aliases: string[] };
type Catalogo = { versao: number; areas: (Rotulo & { assuntos: Rotulo[] })[]; instituicoes: Rotulo[] };
type Par = { parent: string; value: string };
type RespostaCatalogo = { corpo: string; etag: string; fonte: "banco" | "snapshot" };

const chave = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().trim().replace(/\s+/g, " ");
const ordenar = <T extends Rotulo>(rotulos: Iterable<T>) =>
  [...rotulos].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
const resolver = <T extends Rotulo>(rotulos: T[], nome: string) => rotulos.find((r) =>
  [r.nome, ...r.aliases].some((alias) => chave(alias) === chave(nome)),
);

export function montarCatalogo(pares: Par[]): Catalogo {
  const areas = new Map<string, { rotulo: Rotulo; assuntos: Map<string, Rotulo> }>();
  for (const { parent, value } of pares) {
    const areaBruta = parent.trim(), assuntoBruto = value.trim();
    if (!areaBruta || !assuntoBruto) continue;
    const area = resolver(snapshot.areas, areaBruta);
    const nomeArea = area?.nome ?? areaBruta;
    const canonico = resolver(area?.assuntos ?? [], assuntoBruto);
    const nomeAssunto = canonico?.nome ?? assuntoBruto;
    const areaKey = chave(nomeArea), assuntoKey = chave(nomeAssunto);
    let grupo = areas.get(areaKey);
    if (!grupo) {
      grupo = { rotulo: { nome: nomeArea, aliases: [...(area?.aliases ?? [])] }, assuntos: new Map() };
      areas.set(areaKey, grupo);
    }
    if (areaBruta !== grupo.rotulo.nome && !grupo.rotulo.aliases.includes(areaBruta))
      grupo.rotulo.aliases.push(areaBruta);
    const anterior = grupo.assuntos.get(assuntoKey);
    const nome = anterior?.nome ?? nomeAssunto;
    const aliases = [...new Set([...(anterior?.aliases ?? []), ...(canonico?.aliases ?? []), assuntoBruto])]
      .filter((alias) => alias !== nome).sort();
    grupo.assuntos.set(assuntoKey, { nome, aliases });
  }
  return {
    versao: snapshot.versao,
    areas: ordenar(Array.from(areas.values(), ({ rotulo, assuntos }) => ({
      ...rotulo, aliases: rotulo.aliases.sort(), assuntos: ordenar(assuntos.values()),
    }))),
    instituicoes: snapshot.instituicoes,
  };
}

async function serializar(catalogo: Catalogo, fonte: RespostaCatalogo["fonte"]): Promise<RespostaCatalogo> {
  const corpo = JSON.stringify(catalogo);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(corpo));
  const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return { corpo, etag: '"' + hex + '"', fonte };
}

let cache: { ate: number; dados: RespostaCatalogo } | undefined;
let pendente: Promise<RespostaCatalogo> | undefined;

async function lerCatalogo(): Promise<RespostaCatalogo> {
  if (cache && Date.now() < cache.ate) return cache.dados;
  pendente ??= (async () => {
    try {
      // Query only the precomputed taxonomy counters. Do not select counts,
      // question text, answers, or any per-user data. No input from the caller.
      const capacidade = 1000;
      const { data, error } = await supabaseAdmin.from("question_filter_meta")
        .select("parent,value")
        .eq("kind", "subject")
        .gt("n", 0)
        .order("parent")
        .order("value")
        .limit(capacidade)
        .abortSignal(AbortSignal.timeout(3000));
      if (error || !data || data.length === capacidade) throw new Error("Catálogo indisponível ou incompleto");
      const atual = montarCatalogo(data);
      if (!atual.areas.length) throw new Error("Catálogo vazio");
      const dados = await serializar(atual, "banco");
      cache = { ate: Date.now() + 300_000, dados };
      return dados;
    } catch {
      // Prefer the last valid live result; a cold start can serve the audited snapshot.
      const dados = cache?.dados
        ? { ...cache.dados, fonte: "snapshot" as const }
        : await serializar(snapshot, "snapshot");
      cache = { ate: Date.now() + 30_000, dados };
      return dados;
    }
  })().finally(() => { pendente = undefined; });
  return pendente;
}

export async function responderCatalogo(request: Request): Promise<Response> {
  const headers = new Headers({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "ETag, X-Catalogo-Fonte",
  });
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "If-None-Match");
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    headers.set("Allow", "GET, HEAD, OPTIONS");
    return new Response(null, { status: 405, headers });
  }

  const { corpo, etag, fonte } = await lerCatalogo();
  headers.set("ETag", etag);
  headers.set("X-Catalogo-Fonte", fonte);
  headers.set("Cache-Control", "public, no-cache");
  const condicao = request.headers.get("If-None-Match");
  if (condicao?.split(",").some((tag) => {
    const valor = tag.trim();
    return valor === "*" || valor.replace(/^W\//, "") === etag;
  })) return new Response(null, { status: 304, headers });

  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(request.method === "GET" ? corpo : null, { headers });
}
