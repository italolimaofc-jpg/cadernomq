import { parseTaxonomyV2, TAXONOMY_V2_PATH, type TaxonomyV2 } from "./canonical-taxonomy";
import { buscarTaxonomiaPublicaV2, buscarTaxonomiaVersaoV2 } from "./catalogo-publico.server";
import { z } from "zod";

export { TAXONOMY_V2_PATH };
type Cached = { catalog: TaxonomyV2; body: string; etag: string; until: number };
let cache: Cached | undefined;
let retryAt = 0;
let pending: Promise<Cached | null> | undefined;
const taxonomyVersionSchema = z.object({
  version: z.literal(2),
  manifestHash: z.string().regex(/^[0-9a-f]{64}$/i),
  revision: z.number().int().nonnegative(),
  facetHash: z.string().regex(/^[0-9a-f]{64}$/i),
});
async function readCatalog(): Promise<{ value: Cached; stale: boolean } | null> {
  if (cache && cache.until > Date.now()) return { value: cache, stale: false };
  if (Date.now() < retryAt) return cache ? { value: cache, stale: true } : null;
  pending ??= (async () => {
    try {
      // Metadata-only probe prevents repeatedly fetching the full registry when
      // the public revision advances for a comment or other non-taxonomy edit.
      let catalog: TaxonomyV2 | undefined;
      if (cache?.catalog.facetHash) {
        try {
          const version = taxonomyVersionSchema.parse(await buscarTaxonomiaVersaoV2());
          if (
            version.manifestHash === cache.catalog.manifestHash &&
            version.facetHash === cache.catalog.facetHash
          )
            catalog = { ...cache.catalog, revision: version.revision };
        } catch {
          /* older servers can still serve the full v2 contract */
        }
      }
      catalog ??= parseTaxonomyV2(await buscarTaxonomiaPublicaV2());
      const body = JSON.stringify(catalog);
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
      const etag =
        '"' +
        Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("") +
        '"';
      cache = { catalog, body, etag, until: Date.now() + 60_000 };
      retryAt = 0;
      return cache;
    } catch {
      retryAt = Date.now() + 30_000;
      return null;
    }
  })().finally(() => {
    pending = undefined;
  });
  const result = await pending;
  return result ? { value: result, stale: false } : cache ? { value: cache, stale: true } : null;
}

export async function respondTaxonomyV2(request: Request): Promise<Response> {
  const headers = new Headers({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "ETag, X-Catalogo-Fonte",
    "Cache-Control": "public, no-cache",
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
  const data = await readCatalog();
  if (!data) {
    headers.set("Cache-Control", "no-store");
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("Retry-After", "30");
    return new Response(
      request.method === "HEAD"
        ? null
        : JSON.stringify({ version: 2, available: false, fallback: "/api/catalogo" }),
      { status: 503, headers },
    );
  }
  headers.set("ETag", data.value.etag);
  headers.set("X-Catalogo-Fonte", data.stale ? "snapshot" : "banco");
  const condition = request.headers.get("If-None-Match");
  if (
    condition?.split(",").some((tag) => {
      const val = tag.trim();
      return val === "*" || val.replace(/^W\//, "") === data.value.etag;
    })
  )
    return new Response(null, { status: 304, headers });
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(request.method === "GET" ? data.value.body : null, { headers });
}
