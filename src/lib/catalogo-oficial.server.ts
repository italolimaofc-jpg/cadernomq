import catalogo from "./catalogo-oficial.json";

export const CAMINHO_CATALOGO = "/api/catalogo";
// A lista revisada vem dos rótulos de destino e aliases das migrações 0017 e 0019.
// Servir o arquivo mantém a publicação independente dos dados e do estado do banco.
const corpo = JSON.stringify(catalogo);
let etag: Promise<string> | undefined;

function obterEtag() {
  etag ??= crypto.subtle.digest("SHA-256", new TextEncoder().encode(corpo)).then((hash) => {
    const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0"));
    return `"${hex.join("")}"`;
  });
  return etag;
}

export async function responderCatalogo(request: Request): Promise<Response> {
  const headers = new Headers({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "ETag",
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

  const identificador = await obterEtag();
  headers.set("ETag", identificador);
  headers.set("Cache-Control", "public, no-cache");
  const condicao = request.headers.get("If-None-Match");
  if (
    condicao?.split(",").some((tag) => {
      const valor = tag.trim();
      return valor === "*" || valor.replace(/^W\//, "") === identificador;
    })
  ) {
    return new Response(null, { status: 304, headers });
  }

  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(request.method === "GET" ? corpo : null, { headers });
}
