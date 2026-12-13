const CACHE = "caderno-flashcards-shell-v8";
const ROOT = "/flashcards-offline/";
const ENTRY = ROOT + "index.html";
const FILES = {
  [ENTRY]: "text/html",
  [ROOT + "style.css"]: "text/css",
  [ROOT + "shell.js"]: "javascript",
  [ROOT + "viewer.js"]: "javascript",
  [ROOT + "store.js"]: "javascript",
  "/caderno-wordmark-vivo.svg": "image/svg+xml",
};
const AREAS =
  /^\/(?:$|(?:painel|banco-publico|caderno|area-estudo|flashcards|comunidade|erros|simulado|adicionar|admins|relatos)(?:\/|$))/;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const migrating = keys.some((key) => /^caderno-flashcards-shell-v[1-7]$/.test(key)) && !keys.includes(CACHE);
      const cache = await caches.open(CACHE);
      try {
        // Consume each response before requesting the next asset.
        for (const [path, type] of Object.entries(FILES)) {
          const response = await fetch(path, {
            cache: "reload",
            redirect: "error",
            credentials: "omit",
          });
          if (
            !response.ok ||
            !response.headers.get("content-type")?.includes(type) ||
            (path === ENTRY && !(await response.clone().text()).includes('class="offline-shell"'))
          ) {
            throw new Error("Recurso offline inválido: " + path);
          }
          await cache.put(path, response);
        }
      } catch (error) {
        await caches.delete(CACHE);
        throw error;
      }
      // Existing pages have no update button. Adopt the corrected worker
      // without reloading them; their next navigation uses fresh HTML.
      if (migrating) await self.skipWaiting();
    })(),
  );
});
self.addEventListener("message", (event) => {
  if (event.data?.type === "CADERNO_ACTIVATE_UPDATE") event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Start the online document request in parallel with cold worker startup.
      try { await self.registration.navigationPreload?.enable(); } catch { /* normal fetch remains available */ }
      await self.clients.claim();
      for (const key of await caches.keys()) {
        if (key.startsWith("caderno-flashcards-shell-") && key !== CACHE) await caches.delete(key);
      }
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (!url.search && (Object.hasOwn(FILES, url.pathname) || url.pathname === ROOT)) {
    event.respondWith(
      (async () =>
        (await caches.match(url.pathname === ROOT ? ENTRY : url.pathname, { cacheName: CACHE })) ??
        fetch(request))(),
    );
    return;
  }
  if (request.mode === "navigate" && AREAS.test(url.pathname)) {
    event.respondWith(
      (async () => {
        // Do not reuse HTTP-cached SSR when no network is available for its scripts.
        if (self.navigator.onLine !== false) {
          try {
            const preloaded = await Promise.resolve(event.preloadResponse).catch(() => undefined);
            // A legacy preload can be cached SSR that points at old bundles.
            if (preloaded?.headers.get("x-caderno-navigation") === "fresh") return preloaded;
            if (preloaded?.body) void preloaded.body.cancel().catch(() => {});
            return await fetch(request, { cache: "no-store" });
          } catch {
            // A reachable network may still be unable to contact the app.
          }
        }
        return (await caches.match(ENTRY, { cacheName: CACHE })) ?? Response.error();
      })(),
    );
  }
});
