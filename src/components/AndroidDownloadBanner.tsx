import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Download, Smartphone, X } from "lucide-react";

const DISMISS_KEY = "caderno:android-download-dismissed";
const DISMISS_FOR_MS = 7 * 24 * 60 * 60 * 1000;
const APK_PATH = /^\/downloads\/caderno-android-[a-z0-9][a-z0-9._-]*\.apk$/i;

type AndroidDownload = { apk: string; version: string };

function isAndroidBrowser() {
  return /Android/i.test(navigator.userAgent)
    && window.matchMedia("(max-width: 1023px)").matches
    && !Capacitor.isNativePlatform()
    && !window.matchMedia("(display-mode: standalone)").matches;
}

function wasDismissed() {
  try {
    return Number(window.localStorage.getItem(DISMISS_KEY) ?? 0) > Date.now();
  } catch {
    return false;
  }
}

export function AndroidDownloadBanner() {
  const [download, setDownload] = useState<AndroidDownload | null>(null);

  useEffect(() => {
    if (!isAndroidBrowser() || wasDismissed()) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      const manifest = await fetch("/downloads/android.json", { signal, cache: "no-cache" });
      if (!manifest.ok || !manifest.headers.get("content-type")?.includes("application/json")) return;
      const config: { apk?: unknown; version?: unknown } = await manifest.json();
      if (typeof config?.apk !== "string" || !APK_PATH.test(config.apk) ||
          typeof config.version !== "string" || !/^\d+(\.\d+){0,3}$/.test(config.version)) return;
      const file = await fetch(config.apk, { method: "HEAD", signal });
      const type = file.headers.get("content-type")?.split(";")[0];
      if (file.ok && !file.redirected && !signal.aborted &&
          (type === "application/vnd.android.package-archive" || type === "application/octet-stream")) {
        setDownload({ apk: config.apk, version: config.version });
      }
    }

    void load().catch(() => { /* Sem download publicado, não exibe o aviso. */ });
    return () => controller.abort();
  }, []);

  if (!download) return null;

  function dismiss() {
    setDownload(null);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_FOR_MS));
    } catch {
      // O aviso continua fechado nesta visita com o armazenamento desativado.
    }
  }

  return (
    <aside
      aria-label="Caderno para Android"
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-card p-3 lg:hidden"
    >
      <Smartphone className="size-5 shrink-0 text-primary-text" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">Caderno para Android</p>
        <p className="text-xs text-muted-foreground">Versão {download.version} · Instalação via APK</p>
      </div>
      <a
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-primary-text hover:underline focus-visible:outline-2"
        href={download.apk}
        download
      >
        <Download className="size-4" aria-hidden="true" />
        Baixar APK
      </a>
      <button
        type="button"
        onClick={dismiss}
        className="inline-grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-2"
        aria-label="Dispensar aviso do app Android"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
