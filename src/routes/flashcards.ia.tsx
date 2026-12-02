import { useServerFn } from "@tanstack/react-start";
import { useAiSettings } from "@/lib/use-ai-settings";
import { AiSettings } from "@/components/ByokDialog";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { pdfToText } from "@/lib/pdf";
import { useFlashcards } from "@/lib/flashcards";
import { generateFlashcards, type GeneratedCard } from "@/lib/flashcards.functions";
import { AiCardPreview } from "@/components/AiCardPreview";

export const Route = createFileRoute("/flashcards/ia")({
  head: () => ({
    meta: [
      { title: "Gerar flashcards com IA — Caderno de Questões" },
      { name: "description", content: "Transforme PDFs, documentos Word e textos em flashcards." },
      { property: "og:title", content: "Gerar flashcards com IA — Caderno de Questões" },
      { property: "og:description", content: "Transforme documentos em flashcards." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GerarIA,
});

const LEVELS = [
  { id: "basico", label: "Básico", desc: "Definições, conceitos, classificações e características." },
  { id: "intermediario", label: "Intermediário", desc: "Mecanismos, relações entre estruturas, causa e consequência." },
  { id: "avancado", label: "Avançado", desc: "Raciocínio clínico, correlações anatomoclínicas, integração." },
] as const;

async function fileToText(file: File, onProgress: (p: number) => void): Promise<string> {
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext === "pdf") return pdfToText(file, onProgress);
  if (ext === "docx") {
    const mammoth = await import("mammoth/mammoth.browser");
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    onProgress(1);
    return value;
  }
  onProgress(1);
  return file.text();
}

function GerarIA() {
  const ai = useAiSettings();
  const generateCards = useServerFn(generateFlashcards);
  const { decks, createDeck, addCards } = useFlashcards();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [count, setCount] = useState(10);
  const [level, setLevel] = useState<(typeof LEVELS)[number]["id"]>("basico");
  const [area, setArea] = useState("");
  const [subject, setSubject] = useState("");
  const [generating, setGenerating] = useState(false);
  const [cards, setCards] = useState<GeneratedCard[] | null>(null);

  async function onFile(file: File) {
    setProgress(0);
    setCards(null);
    try {
      const t = await fileToText(file, setProgress);
      if (t.length < 50) throw new Error("Não encontrei texto suficiente neste arquivo.");
      setText(t.slice(0, 200_000));
      setFileName(file.name);
      toast.success("Documento lido");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao ler o arquivo");
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  async function generate() {
    if (!text) return;
    if (!area.trim() || !subject.trim()) { toast.error("Informe a disciplina e o assunto."); return; }
    setGenerating(true);
    try {
      const out = await generateCards({ data: { text, count, level, area: area.trim(), subject: subject.trim(), byok: ai.byok } });
      if (!out.length) throw new Error("A IA não retornou cartões.");
      setCards(out);
    } catch (err) {
      ai.reportError(err);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="font-display text-5xl">Gerar com IA</h1>
      <p className="text-muted-foreground">Envie um PDF, DOCX ou TXT e transforme o conteúdo em flashcards.</p>

      <AiSettings settings={ai} />
      <div className="paper-card space-y-4 p-6">
        <input ref={input} type="file" accept=".pdf,.docx,.txt,application/pdf,text/plain" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        <button type="button" className="btn-primary" onClick={() => input.current?.click()}>Selecionar documento</button>
        {progress !== null && (
          <div>
            <p className="text-xs text-muted-foreground">Lendo documento… {Math.round(progress * 100)}%</p>
            <div className="progress-track mt-1"><div className="progress-fill" style={{ width: `${progress * 100}%` }} /></div>
          </div>
        )}
        {text && <p className="text-sm text-muted-foreground">📄 {fileName} — {Math.round(text.length / 1000)} mil caracteres lidos.</p>}

        {text && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Disciplina</span>
                <input className="tag-input w-full" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Ex.: Fisiologia" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Assunto</span>
                <input className="tag-input w-full" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ex.: Sistema cardiovascular" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Quantidade de cartões</span>
                <input className="tag-input w-full" type="number" min={3} max={50} value={count} onChange={(e) => setCount(Math.max(3, Math.min(50, Number(e.target.value) || 3)))} />
              </label>
            </div>
            <div>
              <span className="mb-1 block text-xs uppercase tracking-widest text-muted-foreground">Nível de profundidade</span>
              <div className="space-y-2">
                {LEVELS.map((l) => (
                  <label key={l.id} className="option cursor-pointer">
                    <input type="radio" name="level" checked={level === l.id} onChange={() => setLevel(l.id)} />
                    <span><strong>{l.label}</strong> — <span className="text-muted-foreground">{l.desc}</span></span>
                  </label>
                ))}
              </div>
            </div>
            <button type="button" className="btn-primary" disabled={generating || !ai.canUse} onClick={generate}>{generating ? "Gerando…" : "Gerar flashcards"}</button>
          </>
        )}
      </div>

      {cards && (
        <AiCardPreview
          cards={cards}
          area={area.trim() || "Geral"}
          subject={subject.trim() || "Geral"}
          decks={decks}
          defaultDeckName={subject.trim() || fileName.replace(/\.[^.]+$/, "") || "Baralho gerado"}
          onSave={async (id, name, drafts) => {
            const deckId = id ?? (await createDeck({ name, area, subject })).id;
            await addCards(deckId, drafts, "ia");
          }}
          onDiscard={() => setCards(null)}
        />
      )}
    </div>
  );
}
