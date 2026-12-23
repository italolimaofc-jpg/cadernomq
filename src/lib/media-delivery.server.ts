import { supabaseAdmin } from "../integrations/supabase/client.server";

export const MEDIA_PREFIX = "/api/media/";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STORAGE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:png|jpg|jpeg|webp|gif)$/;
export const MEDIA_SIGNED_SECONDS = 120;

type MediaLookup = (id: string) => Promise<string | null>;
type MediaSign = (path: string, seconds: number) => Promise<string | null>;

async function livePath(id: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.rpc("caderno_media_delivery", { p_id: id }).abortSignal(AbortSignal.timeout(5000));
  if (error) throw new Error("Mídia indisponível.");
  return typeof data === "string" ? data : null;
}
/** Preserve the signed path/token but use the browser-reachable backend origin.
 * The server runtime URL may be private inside Lovable Cloud. */
export function publicStorageLink(signed: string, path: string, publicUrl: string | undefined): string | null {
  try {
    const raw = new URL(signed);
    if (raw.pathname !== `/storage/v1/object/sign/question-images/${path}` || !raw.searchParams.get("token")) return null;
    const target = new URL(publicUrl ?? raw.origin);
    if (target.protocol !== "https:" || target.username || target.password) return null;
    return new URL(raw.pathname + raw.search, target.origin).href;
  } catch { return null; }
}
async function signPath(path: string, seconds: number): Promise<string | null> {
  const { data, error } = await supabaseAdmin.storage.from("question-images").createSignedUrl(path, seconds);
  return error || !data?.signedUrl ? null : publicStorageLink(data.signedUrl, path, import.meta.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"]);
}

/** Revocable bearer reference: no arbitrary path, URL, bucket or query forwarded.
 * A still-linked material can be viewed by someone holding the random URL, as
 * with previous shared links; the Storage credential itself expires quickly.
 */
export async function responderMidia(request: Request, lookup: MediaLookup = livePath, sign: MediaSign = signPath): Promise<Response> {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    headers.set("Allow", "GET, HEAD, OPTIONS");
    return new Response(null, { status: 405, headers });
  }
  const url = new URL(request.url);
  const id = url.pathname.startsWith(MEDIA_PREFIX) ? url.pathname.slice(MEDIA_PREFIX.length) : "";
  if (!ID.test(id) || url.search) return new Response(null, { status: 404, headers });
  try {
    const path = await lookup(id);
    if (!path || !STORAGE_PATH.test(path)) return new Response(null, { status: 404, headers });
    const target = await sign(path, MEDIA_SIGNED_SECONDS);
    if (!target) return new Response(null, { status: 404, headers });
    // Do not forward a client-provided destination or the credential in logs/body.
    headers.set("Location", target);
    return new Response(null, { status: 302, headers });
  } catch {
    // Uniform response; no storage path or user information exposed.
    return new Response(null, { status: 503, headers });
  }
}
