import { useEffect, useRef, useState, useSyncExternalStore } from "react";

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

export function OfflineFlashcards({ owner }: { owner: string | null }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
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
  }, [owner]);

  return (
    <section id="baralhos-baixados" aria-labelledby="titulo-baixados">
      <h2 id="titulo-baixados" className="study-section-title">
        Baralhos baixados
      </h2>
      <div className="offline-decks" ref={host}>
        <p role="status">
          {error
            ? "Não foi possível abrir os baralhos deste aparelho."
            : "Carregando baralhos baixados…"}
        </p>
      </div>
    </section>
  );
}
