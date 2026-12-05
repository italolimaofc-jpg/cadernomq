import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type CSSProperties, type KeyboardEvent as EditorKeyEvent } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { Check, Loader2, Save, Trash2, BookOpen, Pencil, Maximize2, Minimize2, FileInput, PanelsTopLeft } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SummaryReader } from "@/components/SummaryReader";
import { Button } from "@/components/ui/button";
import { scheduleSummarySave } from "@/lib/summary-content";

import { pdfToText, type PdfTextPage } from "@/lib/pdf";
import { PdfSplitViewer } from "./PdfSplitViewer";
import type { RichSummaryEditorHandle } from "./RichSummaryEditor";

const RichSummaryEditor = lazy(() => import("./RichSummaryEditor").then((m) => ({ default: m.RichSummaryEditor })));
export type Summary = {
  id: string; user_id: string; title: string; area: string; subject: string;
  content: string; is_public: boolean; created_at: string; updated_at: string;
};
type Payload = Pick<Summary, "title" | "area" | "subject" | "content" | "is_public">;
const inp = "field block text-sm";

export function SummaryEditor({ summary, defaultArea, defaultSubject, onSaved, onDeleted, onCancel }: {
  summary?: Summary | null;
  defaultArea?: string | undefined; defaultSubject?: string | undefined;
  onSaved: (id: string) => void; onDeleted?: () => void; onCancel: () => void;
}) {
  const [title, setTitle] = useState(summary?.title ?? "");
  const [area, setArea] = useState(summary?.area ?? defaultArea ?? "");
  const [subject, setSubject] = useState(summary?.subject ?? defaultSubject ?? "");
  const [content, setContent] = useState(summary?.content ?? "");
  const [isPublic, setIsPublic] = useState(summary?.is_public ?? false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [pdf, setPdf] = useState<File | null>(null);
  const [pane, setPane] = useState<"pdf" | "summary">("summary");
  const [width, setWidth] = useState(48);
  const [progress, setProgress] = useState<number | null>(null);
  const importing = progress !== null;
  const extracting = useRef(false);
  const editor = useRef<RichSummaryEditorHandle>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const splitInput = useRef<HTMLInputElement>(null);
  const region = useRef<HTMLElement>(null);
  const focusButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const pdfTab = useRef<HTMLButtonElement>(null);
  const summaryTab = useRef<HTMLButtonElement>(null);
  const payload: Payload = { title: title.trim(), area: area.trim(), subject: subject.trim(), content, is_public: isPublic };
  const snapshot = JSON.stringify(payload);
  const [savedSnapshot, setSavedSnapshot] = useState(summary ? snapshot : "");
  const persisted = useRef(savedSnapshot);
  const latest = useRef({ payload, snapshot, uploading });
  latest.current = { payload, snapshot, uploading };
  const id = useRef(summary?.id ?? null);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const mounted = useRef(true);
  const dirty = snapshot !== savedSnapshot;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // Every write is serialized. A completed older write never marks newer edits as saved.
  const save = useCallback((manual = false): Promise<boolean> => {
    const requested = latest.current;
    if (requested.uploading || extracting.current) return Promise.resolve(false);
    if (!requested.payload.title || !requested.payload.area || !requested.payload.subject) {
      if (manual) toast.error("Preencha título, área e assunto.");
      return Promise.resolve(false);
    }
    setBusy(true);
    const next = queue.current.then(async () => {
      if (persisted.current === requested.snapshot && id.current) return true;
      try {
        if (id.current) {
          const { data, error } = await supabase.from("summaries").update(requested.payload).eq("id", id.current).select("id").single();
          if (error || !data) throw error ?? new Error("Resumo não encontrado");
        } else {
          const { data, error } = await supabase.from("summaries").insert(requested.payload).select("id").single();
          if (error || !data) throw error ?? new Error("Falha ao salvar");
          id.current = data.id;
        }
        persisted.current = requested.snapshot;
        if (mounted.current) { setSavedSnapshot(requested.snapshot); setFailed(false); }
        return true;
      } catch {
        if (mounted.current) setFailed(true);
        toast.error("Não foi possível salvar o resumo. Suas alterações continuam no editor.");
        return false;
      }
    });
    queue.current = next;
    void next.finally(() => { if (mounted.current && queue.current === next) setBusy(false); });
    return next;
  }, []);

  useEffect(() => {
    if (!id.current || !dirty || uploading || importing || busy || failed || !payload.title || !payload.area || !payload.subject) return;
    return scheduleSummarySave(() => { void save(); });
  }, [snapshot, dirty, uploading, importing, busy, failed, save, payload.title, payload.area, payload.subject]);

  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) { if (dirty || uploading || importing || busy) { event.preventDefault(); event.returnValue = ""; } }
    window.addEventListener("beforeunload", beforeUnload);
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void save(true); }
    }
    window.addEventListener("keydown", shortcut);
    return () => { window.removeEventListener("beforeunload", beforeUnload); window.removeEventListener("keydown", shortcut); };
  }, [dirty, uploading, importing, busy, save]);

  async function finish() {
    const saved = await save(true);
    if (saved && persisted.current === latest.current.snapshot && id.current) { toast.success("Resumo salvo"); onSaved(id.current); }
  }
  async function back() {
    if (uploading || importing || busy) return;
    if (dirty) {
      if (id.current) { await finish(); return; }
      if (!confirm("Descartar este resumo ainda não salvo?")) return;
    }
    if (id.current) onSaved(id.current); else onCancel();
  }
  async function remove() {
    if (!id.current || busy || uploading || importing || !confirm("Excluir este resumo?")) return;
    setBusy(true);
    const { error } = await supabase.from("summaries").delete().eq("id", id.current);
    if (error) { toast.error("Não foi possível excluir o resumo."); setBusy(false); return; }
    toast.success("Resumo excluído"); onDeleted?.();
  }

  useEffect(() => {
    if (!focusMode || !region.current) return;
    const hidden: HTMLElement[] = [];
    for (let node: HTMLElement = region.current; node.parentElement; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node || !(sibling instanceof HTMLElement) || sibling.inert || sibling.matches("[data-sonner-toaster], script, style")) continue;
        sibling.inert = true;
        hidden.push(sibling);
      }
      if (node.parentElement === document.body) break;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    focusButton.current?.focus({ preventScroll: true });
    return () => {
      hidden.forEach((element) => { element.inert = false; });
      document.body.style.overflow = previousOverflow;
    };
  }, [focusMode]);

  function focusKeys(event: EditorKeyEvent<HTMLElement>) {
    if (!focusMode || event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setFocusMode(false);
      focusButton.current?.focus({ preventScroll: true });
    } else if (event.key === "Tab" && event.currentTarget.contains(event.target as Node)) {
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), a[href], [tabindex], [contenteditable="true"]',
      )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls.at(-1);
      if (first && last && (event.shiftKey ? event.target === first : event.target === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
  }

  function takePdf(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!file) return null;
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
      toast.error("Escolha um arquivo PDF.");
      return null;
    }
    return file;
  }

  async function importPdf(event: ChangeEvent<HTMLInputElement>) {
    const file = takePdf(event);
    if (!file || extracting.current) return;
    if (!editor.current) {
      toast.warning("Aguarde o editor carregar para importar o PDF.");
      return;
    }
    extracting.current = true;
    setProgress(0);
    setPane("summary");
    const pages: PdfTextPage[] = [];
    try {
      await pdfToText(file, (fraction) => {
        if (mounted.current) setProgress(fraction);
      }, (page) => { pages.push(page); });
      if (!mounted.current) return;
      const readable = pages.filter((page) => page.text.trim());
      if (!readable.length) {
        toast.warning("O PDF não tem texto selecionável. PDFs digitalizados precisam de OCR antes da importação.");
      } else if (!editor.current?.appendPdfPages(readable)) {
        toast.error("Não foi possível adicionar o texto ao resumo.");
      } else if (readable.length < pages.length) {
        toast.warning("Texto adicionado. Páginas sem texto selecionável foram ignoradas.");
      } else {
        toast.success("Texto do PDF adicionado ao final do resumo.");
      }
    } catch {
      if (mounted.current) toast.error("Não foi possível extrair o texto do PDF. Confira se o arquivo está protegido ou danificado.");
    } finally {
      extracting.current = false;
      if (mounted.current) setProgress(null);
    }
  }

  return (
    <section ref={region} role={focusMode ? "dialog" : undefined} aria-modal={focusMode || undefined} aria-labelledby={titleId} onKeyDown={focusKeys}
      className={
        focusMode
          ? "fixed inset-0 z-50 min-w-0 space-y-3 overflow-y-auto overflow-x-hidden bg-background p-4 md:p-8"
          : "mx-auto min-w-0 space-y-3"
      }
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="font-display text-2xl">{summary ? "Editar resumo" : "Novo resumo"}</h2>
        <span className={`flex items-center gap-1 text-xs ${failed ? "text-destructive" : !dirty && !busy && !uploading ? "text-success" : "text-muted-foreground"}`} role="status" aria-live="polite">
          {busy || uploading ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : !dirty ? <Check className="h-4 w-4" /> : null}
          {uploading ? "Enviando imagem…" : busy ? "Salvando…" : failed ? "Falha ao salvar" : dirty ? "Alterações pendentes…" : "Salvo"}
        </span>
      </header>
      <label className="block space-y-1 text-sm text-muted-foreground">
        <span>Título</span>
        <input
          className={inp}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setFailed(false);
          }}
        />
      </label>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm text-muted-foreground">
          <span>Área do resumo</span>
          <input
            className={inp}
            value={area}
            onChange={(e) => {
              setArea(e.target.value);
              setFailed(false);
            }}
          />
        </label>
        <label className="block space-y-1 text-sm text-muted-foreground">
          <span>Assunto do resumo</span>
          <input
            className={inp}
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setFailed(false);
            }}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={!preview ? "secondary" : "ghost"}
          className="min-h-11"
          disabled={uploading || importing}
          onClick={() => setPreview(false)}
        >
          <Pencil />
          Editar
        </Button>
        <Button
          type="button"
          variant={preview ? "secondary" : "ghost"}
          className="min-h-11"
          disabled={uploading || importing}
          onClick={() => setPreview(true)}
        >
          <BookOpen />
          Modo leitura
        </Button>
        <Button
          ref={focusButton}
          type="button"
          variant="outline"
          className="min-h-11"
          aria-pressed={focusMode}
          onClick={() => setFocusMode((enabled) => !enabled)}
        >
          {focusMode ? <Minimize2 /> : <Maximize2 />}{focusMode ? "Sair da tela cheia" : "Tela cheia"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={preview || uploading || importing}
          onClick={() => importInput.current?.click()}
        >
          <FileInput />Importar PDF
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          aria-pressed={!!pdf}
          onClick={() => {
          if (pdf) { setPdf(null); setPane("summary"); }
          else splitInput.current?.click();
        }}><PanelsTopLeft />{pdf ? "Fechar modo dividido" : "Modo dividido com PDF"}</Button>
      </div>
      <input ref={importInput} type="file" hidden accept=".pdf,application/pdf" onChange={(event) => void importPdf(event)} />
      <input ref={splitInput} type="file" hidden accept=".pdf,application/pdf" onChange={(event) => {
        const file = takePdf(event);
        if (file) { setPdf(file); setPane("pdf"); }
      }} />
      {progress !== null && (
        <div className="space-y-1 text-sm text-muted-foreground">
          <span role="status">Extraindo texto: {Math.round(progress * 100)}%</span>
          <progress aria-label="Progresso da extração do PDF" className="block h-2 w-full accent-primary" value={progress} max={1} />
        </div>
      )}
      {pdf && (
        <>
          <div className="flex flex-wrap gap-2 md:hidden" role="tablist" aria-label="PDF e resumo" onKeyDown={(event) => {
            const next = event.key === "Home" ? "pdf" : event.key === "End" ? "summary"
              : event.key === "ArrowLeft" || event.key === "ArrowRight" ? (pane === "pdf" ? "summary" : "pdf") : null;
            if (!next) return;
            event.preventDefault();
            setPane(next);
            (next === "pdf" ? pdfTab : summaryTab).current?.focus();
          }}>
            <Button ref={pdfTab} id={`${titleId}-pdf-tab`} role="tab" aria-controls={`${titleId}-pdf-panel`} aria-selected={pane === "pdf"}
              tabIndex={pane === "pdf" ? 0 : -1}
              type="button"
              className="min-h-11"
              variant={pane === "pdf" ? "secondary" : "outline"}
              onClick={() => setPane("pdf")}
            >
              PDF
            </Button>
            <Button ref={summaryTab} id={`${titleId}-summary-tab`} role="tab" aria-controls={`${titleId}-summary-panel`} aria-selected={pane === "summary"}
              tabIndex={pane === "summary" ? 0 : -1}
              type="button"
              className="min-h-11"
              variant={pane === "summary" ? "secondary" : "outline"}
              onClick={() => setPane("summary")}
            >
              Resumo
            </Button>
          </div>
          <label className="hidden min-h-10 items-center gap-2 text-sm text-muted-foreground md:flex">
            Largura do leitor
            <input type="range" className="h-10 w-36 accent-primary" min={30} max={65} value={width}
              onChange={(event) => setWidth(event.currentTarget.valueAsNumber)} aria-valuetext={`${width}%`} />
          </label>
        </>
      )}
      <div className={pdf ? "min-w-0 md:grid md:grid-cols-[var(--summary-pdf-columns)] md:items-start md:gap-3" : "min-w-0"}
        style={pdf ? { "--summary-pdf-columns": `minmax(0,${width}fr) minmax(0,${100 - width}fr)` } as CSSProperties : undefined}>
        <div id={`${titleId}-pdf-panel`} role={pdf ? "tabpanel" : undefined} aria-labelledby={pdf ? `${titleId}-pdf-tab` : undefined}
          className={pdf ? `min-w-0 ${pane === "pdf" ? "" : "hidden md:block"}` : "hidden"}>
          {pdf && <PdfSplitViewer file={pdf} />}
        </div>
        <div id={`${titleId}-summary-panel`} role={pdf ? "tabpanel" : undefined} aria-labelledby={pdf ? `${titleId}-summary-tab` : undefined}
          className={pdf && pane === "pdf" ? "hidden min-w-0 md:block" : "min-w-0"}>
          {preview && <SummaryReader content={content} />}
          <div className={preview ? "hidden" : "min-w-0"}>
            <ClientOnly fallback={<p className="p-4 text-muted-foreground">Carregando editor…</p>}>
              <Suspense fallback={<p className="p-4 text-muted-foreground">Carregando editor…</p>}>
                <RichSummaryEditor ref={editor} compactToolbar={focusMode} content={content} onChange={(html) => { setContent(html); setFailed(false); }} onUploading={setUploading} />
              </Suspense>
            </ClientOnly>
          </div>
        </div>
      </div>
      <label className="flex min-h-10 items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={isPublic} onChange={(e) => { setIsPublic(e.target.checked); setFailed(false); }} />
        Tornar público (outros usuários poderão ler e copiar)
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          className="min-h-11"
          disabled={busy || uploading || importing}
          onClick={() => void finish()}
        >
          <Save />
          Salvar
        </Button>
        <Button
          variant="outline"
          className="min-h-11"
          disabled={busy || uploading || importing}
          onClick={() => void back()}
        >
          Voltar à leitura
        </Button>
        {summary && <Button variant="ghost" className="min-h-10 text-destructive" disabled={busy || uploading || importing} onClick={() => void remove()}><Trash2 />Excluir</Button>}
      </div>
    </section>
  );
}
