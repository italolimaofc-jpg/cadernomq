import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Download, Smartphone, X } from "lucide-react";
import { androidUpdate, type AndroidRelease } from "@/lib/android-update";

const CHECK_EVERY_MS = 15 * 60 * 1000;
const SNOOZE_MS = 24 * 60 * 60 * 1000;
const key = (release: AndroidRelease) => "caderno:android-update:" + release.versionCode;
function snoozed(release: AndroidRelease) {
  try { return Number(localStorage.getItem(key(release))) > Date.now(); } catch { return false; }
}

export function AndroidUpdateBanner() {
  const [release, setRelease] = useState<AndroidRelease | null>(null);
  const [linkFallback, setLinkFallback] = useState(false);
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return;
    const life = new AbortController();
    let pending = false;
    let retryAfter = 0;
    async function check() {
      if (pending || Date.now() < retryAfter || life.signal.aborted || !navigator.onLine || document.hidden) return;
      pending = true;
      const checkRequest = new AbortController();
      const abort = () => checkRequest.abort();
      life.signal.addEventListener("abort", abort, { once: true });
      const timeout = window.setTimeout(abort, 10_000);
      const apply = (next: AndroidRelease | null) => { if (!checkRequest.signal.aborted) setRelease(next); };
      try {
        const { App } = await import("@capacitor/app");
        const installed = await App.getInfo();
        const response = await fetch("/downloads/android.json", { cache: "no-store", redirect: "error", signal: checkRequest.signal });
        if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) { apply(null); return; }
        const next = androidUpdate(await response.json(), installed);
        if (!next || snoozed(next)) { apply(null); return; }
        const apk = await fetch(next.apk, { method: "HEAD", cache: "no-store", redirect: "error", signal: checkRequest.signal });
        const mime = apk.headers.get("content-type")?.split(";")[0];
        apply(apk.ok && !apk.redirected && (mime === "application/vnd.android.package-archive" || mime === "application/octet-stream") && !snoozed(next) ? next : null);
      } catch { apply(null); }
      finally {
        pending = false;
        retryAfter = Date.now() + 30_000;
        window.clearTimeout(timeout);
        life.signal.removeEventListener("abort", abort);
      }
    }
    const run = () => { void check(); };
    const reconnect = () => { retryAfter = 0; run(); };
    run();
    window.addEventListener("online", reconnect);
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", run);
    const timer = window.setInterval(run, CHECK_EVERY_MS);
    return () => {
      life.abort();
      window.removeEventListener("online", reconnect);
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", run);
      window.clearInterval(timer);
    };
  }, []);

  if (!release) return null;
  const releaseUrl = new URL(release.apk, window.location.origin).href;
  const download = async () => {
    try {
      const { Browser } = await import("@capacitor/browser");
      await Browser.open({ url: releaseUrl });
    } catch { setLinkFallback(true); }
  };
  function dismiss() {
    if (!release) return;
    try { localStorage.setItem(key(release), String(Date.now() + SNOOZE_MS)); } catch { /* Memória indisponível. */ }
    setLinkFallback(false);
    setRelease(null);
  }

  const action = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-primary-text/30 bg-primary/10 px-3 text-sm font-semibold text-primary-text hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

  return (
    <aside aria-label="Atualização do Caderno para Android"
      className="my-3 grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 gap-y-1 rounded-xl border border-border bg-card p-2.5 sm:px-3">
      <span className="col-start-1 row-start-1 grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary-text" aria-hidden="true">
        <Smartphone className="size-[18px]" />
      </span>
      <div className="col-start-2 row-start-1 min-w-0 pt-0.5">
        <p role="status" className="text-sm font-semibold leading-snug text-foreground">Nova atualização disponível</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Caderno para Android · {release.version}</p>
      </div>
      <div className="col-start-2 col-end-4 row-start-2">
        {linkFallback ? (
          <a href={releaseUrl} download className={action}><Download className="size-4" aria-hidden="true" /> Baixar APK</a>
        ) : (
          <button type="button" className={action} onClick={() => void download()}>
            <Download className="size-4" aria-hidden="true" /> Baixar atualização
          </button>
        )}
      </div>
      <button type="button" onClick={dismiss} aria-label="Lembrar depois" title="Lembrar depois"
        className="col-start-3 row-start-1 grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
        <X className="size-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
