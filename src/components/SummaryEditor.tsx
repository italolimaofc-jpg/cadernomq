import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ImagePicker } from "@/components/ImagePicker";
import { MarkdownView } from "@/components/MarkdownView";
import { cn } from "@/lib/utils";

export type Summary = {
  id: string;
  user_id: string;
  title: string;
  area: string;
  subject: string;
  content: string;
  is_public: boolean;
  created_at: string;
  updated_at: string;
};

const inp = "min-h-10 w-full min-w-0 rounded border border-border bg-card px-2 py-1.5 text-sm";

export function SummaryEditor({
  summary,
  defaultArea,
  defaultSubject,
  onSaved,
  onDeleted,
  onCancel,
}: {
  summary?: Summary | null;
  defaultArea?: string | undefined;
  defaultSubject?: string | undefined;
  onSaved: (id: string) => void;
  onDeleted?: () => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(summary?.title ?? "");
  const [area, setArea] = useState(summary?.area ?? defaultArea ?? "");
  const [subject, setSubject] = useState(summary?.subject ?? defaultSubject ?? "");
  const [content, setContent] = useState(summary?.content ?? "");
  const [isPublic, setIsPublic] = useState(summary?.is_public ?? false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!title.trim() || !area.trim() || !subject.trim()) {
      toast.error("Preencha título, área e assunto.");
      return;
    }
    setBusy(true);
    const payload = { title: title.trim(), area: area.trim(), subject: subject.trim(), content, is_public: isPublic };
    try {
      if (summary) {
        const { error } = await supabase.from("summaries").update(payload).eq("id", summary.id);
        if (error) throw error;
        toast.success("Resumo salvo");
        onSaved(summary.id);
      } else {
        const { data, error } = await supabase.from("summaries").insert(payload).select("id").single();
        if (error || !data) throw error ?? new Error("Falha ao salvar");
        toast.success("Resumo criado");
        onSaved(data.id);
      }
    } catch {
      toast.error("Não foi possível salvar o resumo.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!summary || !confirm("Excluir este resumo?")) return;
    const { error } = await supabase.from("summaries").delete().eq("id", summary.id);
    if (error) {
      toast.error("Não foi possível excluir o resumo.");
      return;
    }
    toast.success("Resumo excluído");
    onDeleted?.();
  }

  return (
    <div className="paper-card min-w-0 space-y-3 p-4">
      <h2 className="font-display text-2xl">{summary ? "Editar resumo" : "Novo resumo"}</h2>
      <input className={inp} placeholder="Título *" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <input className={inp} placeholder="Área *" value={area} onChange={(e) => setArea(e.target.value)} />
        <input className={inp} placeholder="Assunto *" value={subject} onChange={(e) => setSubject(e.target.value)} />
      </div>

      <div className="flex gap-2">
        <button type="button" className={cn("chip min-h-10", !preview && "chip-active")} onClick={() => setPreview(false)}>Editar</button>
        <button type="button" className={cn("chip min-h-10", preview && "chip-active")} onClick={() => setPreview(true)}>Pré-visualizar</button>
      </div>

      {preview ? (
        <div className="min-h-40 rounded border border-border p-3"><MarkdownView content={content} /></div>
      ) : (
        <>
          <textarea
            className={cn(inp, "min-h-64 font-mono")}
            placeholder={"Escreva em markdown.\nTabela: | Coluna A | Coluna B |\nImagem: ![descrição](https://…)"}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Imagens (são inseridas no texto ao anexar)</p>
            <ImagePicker
              images={[]}
              onChange={(urls) => setContent((c) => c + urls.map((u) => `\n\n![imagem](${u})\n`).join(""))}
            />
          </div>
        </>
      )}

      <label className="flex min-h-10 items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
        Tornar público (outros usuários poderão ler e copiar)
      </label>

      <div className="flex flex-wrap gap-2">
        <button className="btn-primary min-h-10" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar"}</button>
        <button className="chip min-h-10" onClick={onCancel}>Cancelar</button>
        {summary && <button className="chip min-h-10 text-destructive" onClick={() => void remove()}>Excluir</button>}
      </div>
    </div>
  );
}
