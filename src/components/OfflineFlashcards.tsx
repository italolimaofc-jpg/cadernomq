import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { OFFLINE_SYNC_RETRY, OFFLINE_SYNC_STATUS, type OfflineSyncStatus } from "@/lib/flashcards-offline";

const VIEWER = "/flashcards-offline/viewer.js";

function subscribe(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function useCadernoOffline() {
  return useSyncExternalStore(
    subscribe,
    () => !navigator.onLine,
    () => false,
  );
}

export function OfflineFlashcards({ owner, collapsible = false }: { owner: string | null; collapsible?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  const [syncStatus, setSyncStatus] = useState<OfflineSyncStatus | null>(null);
  const offline = useCadernoOffline();
  const [expanded, setExpanded] = useState(false);
  const showDecks = !collapsible || expanded;

  useEffect(() => {
    if (!owner || offline) return;
    const onSync = (event: Event) => {
      const info = (event as CustomEvent<OfflineSyncStatus>).detail;
      if (info?.owner !== owner) return;
      setSyncStatus((current) => !info.synced && !info.pending && current?.owner === owner && current.synced && !current.pending ? current : info);
    };
    window.addEventListener(OFFLINE_SYNC_STATUS, onSync);
    window.dispatchEvent(new Event(OFFLINE_SYNC_RETRY));
    return () => window.removeEventListener(OFFLINE_SYNC_STATUS, onSync);
  }, [owner, offline]);

  useEffect(() => {
    const node = host.current;
    if (!showDecks || !node) return;
    setError(false);
    let stopped = false;
    let dispose: (() => void) | undefined;
    void import(/* @vite-ignore */ new URL(VIEWER, window.location.origin).href)
      .then(({ mountOfflineDecks }) => {
        if (!stopped) dispose = mountOfflineDecks(node, owner);
      })
      .catch(() => {
        if (!stopped) setError(true);
      });
    return () => {
      stopped = true;
      dispose?.();
    };
  }, [owner, showDecks]);

  const content = showDecks && (
    <>
      {!offline && owner && syncStatus?.owner === owner && (syncStatus.pending > 0 || syncStatus.synced > 0) && (
        <div className="my-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <p role="status" className="text-muted-foreground">
            {syncStatus.pending
              ? `${syncStatus.pending} avaliações aguardam sincronização. Elas continuam salvas neste aparelho.`
              : "Avaliações sincronizadas com o Caderno."}
          </p>
          {syncStatus.pending > 0 && <button type="button" className="quiet-action min-h-11" onClick={() => window.dispatchEvent(new Event(OFFLINE_SYNC_RETRY))}>Sincronizar agora</button>}
        </div>
      )}
      <div className="offline-decks" ref={host}>
        <p role="status">
          {error
            ? "Não foi possível abrir os baralhos deste aparelho."
            : "Carregando baralhos baixados…"}
        </p>
      </div>
    </>
  );
  if (collapsible) {
    return (
      <details id="baralhos-baixados" className="border-y border-border" onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
          {expanded ? "Ocultar baralhos baixados" : "Mostrar baralhos baixados"}
        </summary>
        {expanded && <div className="pb-3">{content}</div>}
      </details>
    );
  }
  return (
    <section id="baralhos-baixados" aria-labelledby="titulo-baixados">
      <h2 id="titulo-baixados" className="study-section-title">Baralhos baixados</h2>
      {content}
    </section>
  );
}
