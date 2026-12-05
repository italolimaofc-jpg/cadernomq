import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { Check, Loader2, Save, Trash2, BookOpen, Pencil } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SummaryReader } from "@/components/SummaryReader";
import { Button } from "@/components/ui/button";
import { scheduleSummarySave } from "@/lib/summary-content";

const RichSummaryEditor = lazy(() => import("./RichSummaryEditor").then((m) => ({ default: m.RichSummaryEditor })));
export type Summary = {
  id: string; user_id: string; title: string; area: string; subject: string;
  content: string; is_public: boolean; created_at: string; updated_at: string;
};
type Payload = Pick<Summary, "title" | "area" | "subject" | "content" | "is_public">;
const inp = "min-h-10 w-full min-w-0 rounded border border-border bg-background px-2 py-1.5 text-sm";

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
    if (requested.uploading) return Promise.resolve(false);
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
    if (!id.current || !dirty || uploading || busy || failed || !payload.title || !payload.area || !payload.subject) return;
    return scheduleSummarySave(() => { void save(); });
  }, [snapshot, dirty, uploading, busy, failed, save, payload.title, payload.area, payload.subject]);

  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) { if (dirty || uploading || busy) { event.preventDefault(); event.returnValue = ""; } }
    window.addEventListener("beforeunload", beforeUnload);
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void save(true); }
    }
    window.addEventListener("keydown", shortcut);
    return () => { window.removeEventListener("beforeunload", beforeUnload); window.removeEventListener("keydown", shortcut); };
  }, [dirty, uploading, busy, save]);

  async function finish() {
    const saved = await save(true);
    if (saved && persisted.current === latest.current.snapshot && id.current) { toast.success("Resumo salvo"); onSaved(id.current); }
  }
  async function back() {
    if (uploading || busy) return;
    if (dirty) {
      if (id.current) { await finish(); return; }
      if (!confirm("Descartar este resumo ainda não salvo?")) return;
    }
    if (id.current) onSaved(id.current); else onCancel();
  }
  async function remove() {
    if (!id.current || busy || uploading || !confirm("Excluir este resumo?")) return;
    setBusy(true);
    const { error } = await supabase.from("summaries").delete().eq("id", id.current);
    if (error) { toast.error("Não foi possível excluir o resumo."); setBusy(false); return; }
    toast.success("Resumo excluído"); onDeleted?.();
  }

  return (
    <section className="min-w-0 space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl">{summary ? "Editar resumo" : "Novo resumo"}</h2>
        <span className={`flex items-center gap-1 text-xs ${failed ? "text-destructive" : !dirty && !busy && !uploading ? "text-success" : "text-muted-foreground"}`} role="status" aria-live="polite">
          {busy || uploading ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : !dirty ? <Check className="h-4 w-4" /> : null}
          {uploading ? "Enviando imagem…" : busy ? "Salvando…" : failed ? "Falha ao salvar" : dirty ? "Alterações pendentes…" : "Salvo"}
        </span>
      </header>
      <input aria-label="Título" className={inp} placeholder="Título *" value={title} onChange={(e) => { setTitle(e.target.value); setFailed(false); }} />
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <input aria-label="Área do resumo" className={inp} placeholder="Área *" value={area} onChange={(e) => { setArea(e.target.value); setFailed(false); }} />
        <input aria-label="Assunto do resumo" className={inp} placeholder="Assunto *" value={subject} onChange={(e) => { setSubject(e.target.value); setFailed(false); }} />
      </div>
      <div className="flex gap-2">
        <Button type="button" variant={!preview ? "secondary" : "ghost"} className="min-h-10" disabled={uploading} onClick={() => setPreview(false)}><Pencil />Editar</Button>
        <Button type="button" variant={preview ? "secondary" : "ghost"} className="min-h-10" disabled={uploading} onClick={() => setPreview(true)}><BookOpen />Modo leitura</Button>
      </div>
      {preview ? <SummaryReader content={content} /> : (
        <ClientOnly fallback={<p className="p-4 text-muted-foreground">Carregando editor…</p>}>
          <Suspense fallback={<p className="p-4 text-muted-foreground">Carregando editor…</p>}>
            <RichSummaryEditor content={content} onChange={(html) => { setContent(html); setFailed(false); }} onUploading={setUploading} />
          </Suspense>
        </ClientOnly>
      )}
      <label className="flex min-h-10 items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={isPublic} onChange={(e) => { setIsPublic(e.target.checked); setFailed(false); }} />
        Tornar público (outros usuários poderão ler e copiar)
      </label>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-10" disabled={busy || uploading} onClick={() => void finish()}><Save />Salvar</Button>
        <Button variant="outline" className="min-h-10" disabled={busy || uploading} onClick={() => void back()}>Voltar à leitura</Button>
        {summary && <Button variant="ghost" className="min-h-10 text-destructive" disabled={busy || uploading} onClick={() => void remove()}><Trash2 />Excluir</Button>}
      </div>
    </section>
  );
}
