import { StudyMaterialLinkFields } from "@/components/StudyMaterialLinkFields";
import { MATERIAL_LINK_REQUIRED, resolveMaterialLink, suggestMaterialLink } from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { useFlashcards } from "@/lib/flashcards";
import type { Question } from "@/lib/store";
import { cn } from "@/lib/utils";

function toCard(q: Question) {
  const opts = (q.options ?? []) as { letter: string; text: string }[];
  const front = [q.statement, ...opts.map((o) => `${o.letter}) ${o.text}`)].join("\n");
  const ans = String(q.answer ?? "");
  const c = opts.find((o) => o.letter.toUpperCase() === ans.toUpperCase());
  const back = [c ? `Gabarito: ${c.letter}) ${c.text}` : ans ? `Gabarito: ${ans}` : "", q.explanation ?? ""].filter(Boolean).join("\n\n");
  return { front, back: back || "Sem gabarito", area: q.area || "Geral", subject: q.subject || "Geral", tags: ["simulado"], difficulty: null };
}

export function SimuladoCards({ exam, res }: { exam: Question[]; res: Record<string, boolean> }) {
  const { decks, createDeck, addCards } = useFlashcards();
  const [mode, setMode] = useState<"erradas" | "todas">("erradas");
  const [deck, setDeck] = useState("novo");
  const catalog = useStudyMaterialCatalog();
  const [link, setLink] = useState(() => suggestMaterialLink(exam));
  const resolvedLink = resolveMaterialLink(link, catalog.facets, catalog.taxonomy);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const list = mode === "erradas" ? exam.filter((q) => res[q.id] === false) : exam;
  const subj = [...new Set(exam.map((q) => q.subject))].slice(0, 2).join(", ");
  const name = `Simulado ${new Date().toLocaleDateString("pt-BR")}${subj ? ` – ${subj}` : ""}`;

  const gen = async () => {
    if (!list.length) { toast.info("Nenhuma questão para gerar."); return; }
    if (deck === "novo" && !resolvedLink) { toast.error(MATERIAL_LINK_REQUIRED); return; }
    setBusy(true);
    try {
      const id = deck === "novo" ? (await createDeck({ name, ...resolvedLink })).id : deck;
      if (deck === "novo") setDeck(id);
      await addCards(id, list.map(toCard), "simulado");
      setDone(id);
      toast.success(`${list.length} flashcards criados.`);
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };

  return (
    <section className="space-y-3 border-t border-border pt-4" aria-labelledby="simulado-flashcards">
      <h2 id="simulado-flashcards" className="study-section-title">Flashcards para revisão</h2>
      {done ? (
        <Link to="/flashcards/estudar/$deckId" params={{ deckId: done }} className="btn-primary inline-block">Revisar agora</Link>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {(["erradas", "todas"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} className={cn("chip min-h-11", mode === m && "chip-active")} onClick={() => setMode(m)}>{m === "erradas" ? "Só as erradas" : "Todas"}</button>
            ))}
          </div>
          <select aria-label="Baralho de destino" className="field" value={deck} onChange={(e) => setDeck(e.target.value)}>
            <option value="novo">Novo baralho: {name}</option>
            {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          {deck === "novo" && <StudyMaterialLinkFields value={link} onChange={setLink} catalog={catalog} disabled={busy} />}
          <button className="btn-primary" disabled={busy || !list.length} onClick={gen}>{busy ? "Gerando…" : `Gerar ${list.length} flashcards`}</button>
        </>
      )}
    </section>
  );
}
