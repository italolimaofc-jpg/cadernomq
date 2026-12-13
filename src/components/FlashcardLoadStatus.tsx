import { useState } from "react";
import { refreshFlashcards } from "@/lib/flashcards";

export function FlashcardLoadStatus({ scope }: { scope: "decks" | "cards" | "images" }) {
  const [retrying, setRetrying] = useState(false);
  return (
    <div className="paper-card flex flex-wrap items-center justify-between gap-3 p-4">
      <p role="status" className="text-sm">
        {scope === "decks" ? "Não foi possível carregar os baralhos."
          : scope === "cards" ? "Não foi possível carregar todos os cartões."
          : "Não foi possível carregar todas as imagens dos baralhos."}
      </p>
      <button type="button" className="chip min-h-11" disabled={retrying} onClick={async () => {
        setRetrying(true);
        try { await refreshFlashcards(); } catch { /* Keep the load warning visible. */ }
        finally { setRetrying(false); }
      }}>{retrying ? "Carregando…" : "Tentar novamente"}</button>
    </div>
  );
}
