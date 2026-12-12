const CACHE = "caderno-flashcards-shell-v1";
const ROOT = "/flashcards-offline/";
const ENTRY = ROOT + "index.html";
const FILES = [ENTRY, ROOT + "style.css", ROOT + "viewer.js", ROOT + "store.js"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then(async (cache) => {
    for (const path of FILES) {
      const response = await fetch(path, { cache: "reload", redirect: "error" });
      if (!response.ok) throw new Error("Recurso offline indisponível");
      const type = response.headers.get("content-type") ?? "";
      if ((path.endsWith(".js") && !type.includes("javascript")) ||
          (path.endsWith(".css") && !type.includes("text/css")) ||
          (path === ENTRY && !type.includes("text/html"))) throw new Error("Recurso offline inválido");
      await cache.put(path, response);
    }
    await self.skipWaiting();
  }));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then(async (keys) => {
    await Promise.all(keys.filter((k) => k.startsWith("caderno-flashcards-shell-") && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  }));
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (FILES.includes(url.pathname) || url.pathname === ROOT) {
    event.respondWith(caches.open(CACHE).then(async (cache) =>
      (await cache.match(url.pathname === ROOT ? ENTRY : url.pathname)) ?? fetch(event.request)));
    return;
  }
  if (event.request.mode === "navigate" && (url.pathname === "/" || /^\/flashcards(?:\/|$)/.test(url.pathname))) {
    event.respondWith(fetch(event.request).catch(async () => {
      const cached = await (await caches.open(CACHE)).match(ENTRY);
      return cached ?? Response.error();
    }));
  }
});
