import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const text = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const worker = text("../../public/flashcards-offline-sw.js");
const origin = "https://caderno.example";

function boot(online: boolean, offlineShell: object) {
  const listeners = new Map<string, (event: any) => void>();
  const enable = vi.fn(async () => {});
  const claim = vi.fn(async () => {});
  const fetch = vi.fn(async (_request: object, _options: object) => ({ network: true }));
  const match = vi.fn(async () => offlineShell);
  runInNewContext(worker, {
    self: {
      addEventListener: (name: string, callback: (event: any) => void) => listeners.set(name, callback),
      location: { origin }, navigator: { onLine: online }, clients: { claim },
      registration: { navigationPreload: { enable } },
    },
    URL, fetch,
    caches: { match, keys: async () => [] },
  });
  const navigate = async (preloadResponse?: Promise<unknown>) => {
    let response: Promise<unknown> | undefined;
    listeners.get("fetch")?.({ request: { method: "GET", url: origin + "/", mode: "navigate" }, preloadResponse, respondWith: (p: Promise<unknown>) => { response = p; } });
    return await response;
  };
  return { listeners, enable, claim, fetch, match, navigate };
}

describe("offline shell at app startup", () => {
  it("uses the same cache in the service worker and the download verifier", () => {
    const cache = worker.match(/const CACHE = "([^"]+)"/)?.[1];
    expect(cache).toBeTruthy();
    expect(text("./flashcards-offline.ts")).toContain('const SHELL_CACHE = "' + cache + '"');
  });

  it("uses preloaded navigation without a duplicate request", async () => {
    const fixture = boot(true, {});
    let activation: Promise<unknown> | undefined;
    fixture.listeners.get("activate")?.({ waitUntil: (p: Promise<unknown>) => { activation = p; } });
    await activation;
    const response = { preloaded: true, headers: new Headers({ "x-caderno-navigation": "fresh" }) };
    expect(await fixture.navigate(Promise.resolve(response))).toBe(response);
    expect(fixture.enable).toHaveBeenCalledOnce();
    expect(fixture.claim).toHaveBeenCalledOnce();
    expect(fixture.fetch).not.toHaveBeenCalled();
  });

  it("rejects a legacy preloaded document and fetches the running build", async () => {
    const fixture = boot(true, {});
    const old = { headers: new Headers({ "cache-control": "max-age=3600" }) };
    expect(await fixture.navigate(Promise.resolve(old))).toEqual({ network: true });
    expect(fixture.fetch).toHaveBeenCalledWith(expect.anything(), { cache: "no-store" });
  });

  it("falls back to network on a preload failure and to the cached shell offline", async () => {
    const shell = { offline: true };
    const online = boot(true, shell);
    expect(await online.navigate(Promise.reject(new Error("preload failed")))).toEqual({ network: true });
    expect(online.fetch).toHaveBeenCalledOnce();
    online.fetch.mockRejectedValueOnce(new Error("network failed"));
    expect(await online.navigate()).toBe(shell);
    const offline = boot(false, shell);
    expect(await offline.navigate()).toBe(shell);
    expect(offline.fetch).not.toHaveBeenCalled();
  });
});
