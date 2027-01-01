import { LoadingBlock } from "@/components/ui/skeleton";
import { StudyMaterialLinkFields } from "@/components/StudyMaterialLinkFields";
import { resolveMaterialLink, sameMaterialLink } from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { lazy, Suspense, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type Ref } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { Check, Loader2, Save, Trash2, BookOpen, Pencil, FileInput, PanelsTopLeft } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SummaryReader } from "@/components/SummaryReader";
import { Button } from "@/components/ui/button";
import { scheduleSummarySave } from "@/lib/summary-content";
import {
  discardSummaryDraft, newSummaryDraftId, readSummaryDraft, writeSummaryDraft,
  type SummaryDraft, type SummaryDraftFields,
} from "@/lib/summary-draft";

import { pdfToText, type PdfTextPage } from "@/lib/pdf";
import { PdfSplitViewer } from "./PdfSplitViewer";
import type { RichSummaryEditorHandle } from "./RichSummaryEditor";

const RichSummaryEditor = lazy(() => import("./RichSummaryEditor").then((m) => ({ default: m.RichSummaryEditor })));
export type Summary = {
  id: string; user_id: string; title: string; area: string; subject: string;
  content: string; is_public: boolean; created_at: string; updated_at: string;
};
type Payload = Pick<Summary, "title" | "area" | "subject" | "content" | "is_public">;
export type SummaryEditorHandle = { requestClose: () => Promise<void> };

export function SummaryEditor({ summary, defaultArea, defaultSubject, fullWidth, onShowOutline, draftOwner, localDraft, onSaved, onDeleted, onCancel, ref }: {
  summary?: Summary | null;
  defaultArea?: string | undefined; defaultSubject?: string | undefined;
  ref?: Ref<SummaryEditorHandle>;
  fullWidth?: boolean;
  onShowOutline?: () => void;
  draftOwner?: string | undefined;
  localDraft?: SummaryDraft | null | undefined;
  onSaved: (id: string) => void; onDeleted?: () => void; onCancel: () => void;
}) {
  const initial = summary ?? localDraft?.fields;
  const catalog = useStudyMaterialCatalog();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [area, setArea] = useState(initial?.area ?? defaultArea ?? "");
  const [subject, setSubject] = useState(initial?.subject ?? defaultSubject ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [isPublic, setIsPublic] = useState(initial?.is_public ?? false);
  const [localStatus, setLocalStatus] = useState<"idle" | "stored" | "failed">(localDraft ? "stored" : "idle");
  const [draftId] = useState(() => localDraft?.id ?? newSummaryDraftId());
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pdf, setPdf] = useState<File | null>(null);
  const [pane, setPane] = useState<"pdf" | "summary">("summary");
  const [width, setWidth] = useState(48);
  const [progress, setProgress] = useState<number | null>(null);
  const importing = progress !== null;
  const extracting = useRef(false);
  const editor = useRef<RichSummaryEditorHandle>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const splitInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const pdfTab = useRef<HTMLButtonElement>(null);
  const summaryTab = useRef<HTMLButtonElement>(null);
  const fields: SummaryDraftFields = { title, area, subject, content, is_public: isPublic };
  const raw = JSON.stringify(fields);
  const originalRaw = useRef(raw);
  const lastStoredRaw = useRef(localDraft ? JSON.stringify(localDraft.fields) : null);
  const originalLink = { area: area.trim(), subject: subject.trim() };
  const link = useMemo(() => {
    const choice = { area: area.trim(), subject: subject.trim() };
    return summary && sameMaterialLink(summary, choice) ? choice : resolveMaterialLink(choice, catalog.facets, catalog.taxonomy);
  }, [area, subject, summary, catalog.facets]);
  const linkReady = !!link;
  const payload: Payload = { ...fields, title: title.trim(), ...(link ?? originalLink) };
  const snapshot = JSON.stringify(payload);
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  const persisted = useRef(summary ? savedSnapshot : "");
  const latest = useRef({ payload, snapshot, fields, raw, uploading, linkReady });
  latest.current = { payload, snapshot, fields, raw, uploading, linkReady };
  const id = useRef(summary?.id ?? localDraft?.savedId ?? null);
  const restoringDraft = useRef(!!localDraft);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  const mounted = useRef(true);
  const dirty = snapshot !== savedSnapshot;
  const saved = !!id.current && persisted.current === snapshot && !dirty;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const flushLocal = useCallback((report = true): boolean => {
    if (!draftOwner) return false;
    const current = latest.current;
    if (persisted.current === current.snapshot || (!restoringDraft.current && lastStoredRaw.current === null && current.raw === originalRaw.current)) return true;
    const stored = writeSummaryDraft(draftOwner, { id: draftId, fields: current.fields, savedId: id.current ?? undefined });
    if (stored) lastStoredRaw.current = current.raw;
    if (report && mounted.current) setLocalStatus(stored ? "stored" : "failed");
    return stored;
  }, [draftId, draftOwner]);

  useEffect(() => {
    if (!draftOwner) return undefined;
    const timer = window.setTimeout(() => { flushLocal(); }, 250);
    return () => window.clearTimeout(timer);
  }, [draftOwner, raw, flushLocal]);

  useEffect(() => {
    if (!draftOwner) return undefined;
    const flush = () => { flushLocal(false); };
    const hidden = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
      flush();
    };
  }, [draftOwner, flushLocal]);

  // Every write is serialized. A completed older write never marks newer edits as saved.
  const save = useCallback((manual = false): Promise<boolean> => {
    const requested = latest.current;
    if (requested.uploading || extracting.current) return Promise.resolve(false);
    if (!requested.payload.title || !requested.linkReady) {
      if (manual) toast.error("Preencha o título e selecione um vínculo ou confirme que deseja continuar sem vínculo.");
      return Promise.resolve(false);
    }
    if (draftOwner) flushLocal();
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
        if (draftOwner) {
          const pending = readSummaryDraft(draftOwner);
          if (pending?.id === draftId) {
            if (latest.current.snapshot !== requested.snapshot) {
              flushLocal();
            } else if ([requested.raw, lastStoredRaw.current].includes(JSON.stringify(pending.fields))) {
              discardSummaryDraft(draftOwner, draftId);
            } else {
              // A second tab may have advanced the same draft during a write.
              writeSummaryDraft(draftOwner, { ...pending, savedId: id.current ?? undefined });
            }
          }
        }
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
  }, [draftId, draftOwner, flushLocal]);

  useEffect(() => {
    if (!id.current || !dirty || uploading || importing || busy || failed || !payload.title || !linkReady) return;
    return scheduleSummarySave(() => { void save(); });
  }, [snapshot, dirty, uploading, importing, busy, failed, save, payload.title, linkReady]);

  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      const protectedLocally = draftOwner ? flushLocal(false) : false;
      if ((dirty && !protectedLocally) || uploading || importing || busy) {
        event.preventDefault();
        event.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", beforeUnload);
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey || !(event.target instanceof Node) || !workspaceRef.current?.contains(event.target)) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void save(true); }
    }
    window.addEventListener("keydown", shortcut);
    return () => { window.removeEventListener("beforeunload", beforeUnload); window.removeEventListener("keydown", shortcut); };
  }, [dirty, uploading, importing, busy, save, draftOwner, flushLocal]);

  async function finish() {
    const saved = await save(true);
    if (saved && persisted.current === latest.current.snapshot && id.current) { toast.success("Resumo salvo"); onSaved(id.current); }
  }
  async function back(closeWorkspace = false) {
    if (uploading || importing || busy) return;
    if (draftOwner && persisted.current !== latest.current.snapshot) {
      if (!flushLocal() && !confirm("Não foi possível guardar o rascunho neste navegador. Fechar sem salvar?")) return;
      onCancel();
      return;
    }
    if (dirty) {
      if (id.current) {
        if (closeWorkspace) {
          const saved = await save(true);
          if (saved && persisted.current === latest.current.snapshot) onCancel();
        } else await finish();
        return;
      }
      if (!confirm("Descartar este resumo ainda não salvo?")) return;
    }
    if (id.current && !closeWorkspace) onSaved(id.current); else onCancel();
  }
  useImperativeHandle(ref, () => ({ requestClose: () => back(true) }));
  useEffect(() => {
    titleInput.current?.focus({ preventScroll: true });
  }, []);

  async function remove() {
    if (!id.current || busy || uploading || importing || !confirm("Excluir este resumo?")) return;
    setBusy(true);
    const { error } = await supabase.from("summaries").delete().eq("id", id.current);
    if (error) { toast.error("Não foi possível excluir o resumo."); setBusy(false); return; }
    toast.success("Resumo excluído"); onDeleted?.();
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
    <section ref={workspaceRef} className={`min-w-0 space-y-4 ${pdf || fullWidth ? "" : "mx-auto max-w-4xl"}`}>
      <div className="space-y-2">
        <label className="block space-y-1">
          <span className="sr-only">Título</span>
          <input
            ref={titleInput}
            className="min-h-12 w-full min-w-0 rounded-md bg-transparent py-1 font-display text-3xl font-semibold text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:text-5xl"
            placeholder="Sem título"
            value={title}
            onChange={(e) => { setTitle(e.target.value); setFailed(false); }}
          />
        </label>
        <span className={`flex items-center gap-1 text-xs ${failed ? "text-destructive" : saved ? "text-success" : "text-muted-foreground"}`} role="status" aria-live="polite">
          {busy || uploading ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : saved ? <Check className="size-4" /> : null}
          {uploading ? "Enviando imagem…" : busy ? "Salvando…" : failed ? "Falha ao salvar" : saved ? "Salvo"
            : draftOwner && localStatus === "stored" ? "Rascunho neste navegador"
              : dirty ? "Alterações pendentes…" : "Rascunho novo"}
        </span>
        {draftOwner && localStatus === "failed" && !saved && (
          <p role="alert" className="text-xs text-destructive">Não foi possível guardar o rascunho neste navegador. Use Salvar antes de sair.</p>
        )}
      </div>
      <StudyMaterialLinkFields value={{ area, subject }} catalog={catalog}
        onChange={value => { setArea(value.area); setSubject(value.subject); setFailed(false); }} />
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
          {preview && <SummaryReader content={content} fullWidth={!!fullWidth} />}
          <div className={preview ? "hidden" : "min-w-0"}>
            <ClientOnly fallback={<LoadingBlock kind="editor" label="Carregando editor…" />}>
              <Suspense fallback={<LoadingBlock kind="editor" label="Carregando editor…" />}>
                <RichSummaryEditor ref={editor} onSaveShortcut={() => { void save(true); }} compactToolbar area={area} subject={subject}
                  {...(onShowOutline ? { onShowOutline } : {})} content={content} onChange={(html) => { setContent(html); setFailed(false); }} onUploading={setUploading} />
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
          {summary || saved ? "Voltar à leitura" : draftOwner ? "Fechar rascunho" : "Cancelar"}
        </Button>
        {summary && <Button variant="ghost" className="min-h-10 text-destructive" disabled={busy || uploading || importing} onClick={() => void remove()}><Trash2 />Excluir</Button>}
      </div>
    </section>
  );
}
