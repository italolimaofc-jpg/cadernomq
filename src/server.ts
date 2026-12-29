import "./lib/error-capture";

import { CAMINHO_CATALOGO, responderCatalogo } from "./lib/catalogo-oficial.server";
import { TAXONOMY_V2_PATH, respondTaxonomyV2 } from "./lib/taxonomy-v2.server";
import { MEDIA_PREFIX, responderMidia } from "./lib/media-delivery.server";
import { LEGACY_JOB_PATH, responderLegacyJob } from "./lib/legacy-media-job.server";
import { LEGACY_BACKUP_PATH, responderLegacyBackup } from "./lib/legacy-media-backup.server";
import { LEGACY_RETIRE_PATH, responderLegacyRetire } from "./lib/legacy-media-retire.server";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { WEB_BUILD, WEB_RELEASE_PATH } from "./lib/web-release";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith("/api/ia-export/")) { const { responderArchive } = await import("./lib/ai-collaboration-archive.server"); return responderArchive(request); }
      if (pathname === WEB_RELEASE_PATH && request.method === "GET")
        return Response.json({ version: WEB_BUILD }, { headers: { "cache-control": "no-store" } });
      if (pathname === LEGACY_JOB_PATH) return await responderLegacyJob(request);
      if (pathname === LEGACY_BACKUP_PATH) return await responderLegacyBackup(request);
      if (pathname === LEGACY_RETIRE_PATH) return await responderLegacyRetire(request);
      if (pathname.startsWith(MEDIA_PREFIX)) return await responderMidia(request);
      if (pathname === TAXONOMY_V2_PATH) return await respondTaxonomyV2(request);
      if (pathname === CAMINHO_CATALOGO)
        return await responderCatalogo(request);
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      if (!normalized.headers.get("content-type")?.includes("text/html")) return normalized;
      const headers = new Headers(normalized.headers);
      headers.set("cache-control", "no-store");
      headers.set("x-caderno-navigation", "fresh");
      return new Response(normalized.body, { status: normalized.status, statusText: normalized.statusText, headers });
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
