import { useRef, useState } from "react";
import { toast } from "sonner";
import { parseDeckJson, FLASHCARD_JSON_TEMPLATE, type ParsedDeck } from "@/lib/flashcard-json";
import type { Deck } from "@/lib/flashcards";
import PROMPT from "@/assets/prompt-flashcards-json.txt?raw";

/** Imports a deck from JSON (file or pasted text), with preview and target-deck selection. */
export function DeckImporter({ decks, defaultDeckId, onImport }: {
  decks: Deck[];
  defaultDeckId?: string;
  onImport: (deckId: string | null, deck: ParsedDeck) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [pasted, setPasted] = useState("");
  const [preview, setPreview] = useState<ParsedDeck | null>(null);
  const [target, setTarget] = useState<string>("novo");
  const [saving, setSaving] = useState(false);
  const previewCards = preview ? [...preview.cards, ...preview.images.flatMap((image) => image.cards)] : [];

  function parse(raw: string) {
    try {
      const parsed = parseDeckJson(raw);
      setPreview(parsed);
      setTarget(parsed.images.length ? "novo" : defaultDeckId ?? "novo");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao ler o JSON");
    }
  }

  async function onFile(file: File) {
    parse(await file.text());
    if (input.current) input.current.value = "";
  }

  async function confirm() {
    if (!preview) return;
    setSaving(true);
    try {
      await onImport(target === "novo" ? null : target, preview);
      toast.success(`${previewCards.length} cartões importados`);
      setPreview(null);
      setPasted("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar");
    } finally {
      setSaving(false);
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(FLASHCARD_JSON_TEMPLATE, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = "modelo-flashcards.json"; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="paper-card space-y-3 p-6">
      <p className="font-display text-2xl">Importar JSON</p>
      <p className="text-sm text-muted-foreground">Envie um arquivo ou cole o conteúdo. Você verá uma prévia antes de salvar.</p>
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={saving} onClick={() => input.current?.click()}>Enviar JSON</button>
        <button type="button" className="chip" onClick={downloadTemplate}>Baixar modelo .json</button>
      </div>
      <textarea aria-label="Conteúdo JSON dos flashcards" className="note-box" rows={3} placeholder='Ou cole aqui: { "deck": "...", "cards": [...] }' value={pasted} onChange={(e) => setPasted(e.target.value)} />
      {pasted.trim() && <button type="button" className="chip" onClick={() => parse(pasted)}>Pré-visualizar conteúdo colado</button>}
      <details className="rounded border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium">Prompt para gerar flashcards com IA externa</summary>
        <div className="mt-3 space-y-2">
          <p className="text-sm text-muted-foreground">1. Copie o prompt. 2. Cole numa IA (ChatGPT, Gemini, Claude) junto com seu material. 3. Salve a resposta como .json ou cole acima. Até 30 cartões por vez.</p>
          <button type="button" className="chip" onClick={() => navigator.clipboard.writeText(PROMPT).then(() => toast.success("Prompt copiado"), () => toast.error("Não foi possível copiar"))}>Copiar prompt</button>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-xs text-muted-foreground">{PROMPT}</pre>
        </div>
      </details>
      {preview && (
        <div className="space-y-3 rounded border border-border p-3">
          <p className="text-sm">
            <strong>{previewCards.length}</strong> cartões em <em>{preview.deck}</em>
            {preview.images.length > 0 && <span> · {preview.images.length} {preview.images.length === 1 ? "imagem" : "imagens"}</span>}
            {preview.duplicates > 0 && <span className="text-muted-foreground"> · {preview.duplicates} duplicado(s) ignorado(s)</span>}
          </p>
          <ul className="max-h-72 space-y-2 overflow-auto text-sm">
            {previewCards.map((c, i) => (
              <li key={i} className="rounded bg-muted p-2">
                <p className="text-xs text-muted-foreground">{i + 1}. {c.area} · {c.subject}{c.difficulty ? ` · ${c.difficulty}` : ""}</p>
                <p className="line-clamp-2 font-medium">{c.front}</p>
                <p className="line-clamp-2 text-muted-foreground">{c.back}</p>
              </li>
            ))}
          </ul>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Baralho de destino</span>
            <select className="tag-input w-full" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="novo">Criar novo: {preview.deck}</option>
              {decks.map((d) => <option key={d.id} value={d.id}>Adicionar a: {d.name}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <button type="button" className="btn-primary" disabled={saving} onClick={confirm}>{saving ? "Salvando…" : "Confirmar importação"}</button>
            <button type="button" className="chip" disabled={saving} onClick={() => setPreview(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
