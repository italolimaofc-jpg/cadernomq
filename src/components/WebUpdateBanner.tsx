import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Button } from "@/components/ui/button";
import { WORKER_PATH } from "@/lib/flashcards-offline";
import { hasPendingWebWrite, WEB_BUILD, WEB_RELEASE_PATH } from "@/lib/web-release";

function isCadernoWorker(worker: ServiceWorker | null | undefined): worker is ServiceWorker {
  return !!worker && new URL(worker.scriptURL).pathname === WORKER_PATH;
}

function activate(waiting: ServiceWorker) {
  return new Promise<void>((resolve, reject) => {
    const changed = () => {
      if (navigator.serviceWorker.controller !== waiting) return;
      clearTimeout(timeout);
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
      resolve();
    };
    const timeout = setTimeout(() => {
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
      reject(new Error("A atualização ainda não foi ativada."));
    }, 8000);
    navigator.serviceWorker.addEventListener("controllerchange", changed);
    waiting.postMessage({ type: "CADERNO_ACTIVATE_UPDATE" });
  });
}

export function WebUpdateBanner({ pathname }: { pathname: string }) {
  const [available, setAvailable] = useState(false);
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const path = useRef(pathname);
  path.current = pathname;
  const onPanel = pathname.replace(/\/$/, "") === "/painel";

  useEffect(() => {
    if (Capacitor.isNativePlatform() || !WEB_BUILD || !("serviceWorker" in navigator)) return;
    const lifetime = new AbortController();
    let checking = false;
    async function check() {
      if (checking || !navigator.onLine || document.visibilityState === "hidden") return;
      checking = true;
      try {
        const registration = await navigator.serviceWorker.getRegistration("/");
        if (isCadernoWorker(registration?.active)) await registration?.update().catch(() => {});
        if (!lifetime.signal.aborted)
          setWaiting(isCadernoWorker(registration?.waiting) ? registration.waiting : null);
        const response = await fetch(WEB_RELEASE_PATH, {
          cache: "no-store",
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(5000)]),
        });
        if (!response.ok) return;
        const { version } = await response.json();
        if (!lifetime.signal.aborted && typeof version === "string" && version !== WEB_BUILD) setAvailable(true);
      } catch {
        // Retry on the next foreground check or when connectivity returns.
      } finally {
        checking = false;
      }
    }
    const initial = setTimeout(check, 3500);
    const periodic = setInterval(check, 120_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      lifetime.abort();
      clearTimeout(initial);
      clearInterval(periodic);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, []);

  function safeToReload() {
    return path.current.replace(/\/$/, "") === "/painel" && navigator.onLine &&
      !hasPendingWebWrite() && !document.querySelector('[role="dialog"][data-state="open"], dialog[open], [data-caderno-update-block]');
  }

  async function update() {
    if (applying) return;
    if (!safeToReload()) {
      setMessage("Conclua a edição ou o salvamento e confirme a conexão antes de atualizar.");
      return;
    }
    setApplying(true);
    setMessage(null);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      if (isCadernoWorker(registration?.waiting)) await activate(registration.waiting);
      setAvailable(true);
      if (safeToReload()) window.location.reload();
      else setMessage("Volte ao Painel para terminar a atualização.");
    } catch {
      setMessage("A atualização ainda não foi concluída. Tente novamente.");
    } finally {
      setApplying(false);
    }
  }

  if (!available && !waiting) return null;
  return (
    <aside className="status-panel flex flex-wrap items-center gap-3" aria-label="Atualização do app web">
      <p role="status">{message ?? (onPanel ? "Uma nova versão do Caderno está pronta." : "Uma nova versão está pronta. Abra o Painel quando puder atualizar.")}</p>
      {onPanel && <Button type="button" size="sm" disabled={applying} onClick={() => void update()}>
        {applying ? "Atualizando…" : "Atualizar agora"}
      </Button>}
    </aside>
  );
}
