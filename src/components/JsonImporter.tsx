import { useRef, useState } from "react";
import { toast } from "sonner";
import { JSON_TEMPLATE, parseQuestionsJson, parseQuestionsMeta } from "@/lib/json-import";
import { MAX_PUBLIC_TAG_LENGTH, MAX_PUBLIC_TAGS } from "@/lib/public-tags";
import { questionType } from "@/lib/store";
import { splitNew } from "@/lib/duplicates";
import type { NewQuestion } from "@/lib/extract.functions";

export type ImportItem = NewQuestion & { instituicao: string | null; ano: number | null };

export function JsonImporter({ onImport, existing = [], title = "Importar arquivo JSON", publicTags = false }: { onImport: (items: ImportItem[], fileName: string) => Promise<unknown>; existing?: { statement: string; options?: unknown; answer?: string | null }[]; title?: string; publicTags?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ name: string; items: ImportItem[]; repeated: ImportItem[] } | null>(null);
  const [saving, setSaving] = useState(false);

  async function onFile(file: File) {
    setPreview(null);
    try {
      const raw = await file.text();
      const qs = parseQuestionsJson(raw, { publicTags });
      const meta = parseQuestionsMeta(raw);
      const { fresh, repeated } = splitNew(qs.map((q, i) => ({ ...q, ...(meta[i] ?? { instituicao: null, ano: null }) })), existing);
      setPreview({ name: file.name, items: fresh, repeated });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao ler o arquivo");
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  async function confirm() {
    if (!preview) return;
    setSaving(true);
    try {
      if (preview.items.length) await onImport(preview.items, preview.name);
      toast.success(`${preview.items.length} questões adicionadas${preview.repeated.length ? `; ${preview.repeated.length} repetidas ignoradas` : ""}`);
      setPreview(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar");
    } finally {
      setSaving(false);
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(JSON_TEMPLATE, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = "modelo-questoes.json"; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="paper-card min-w-0 space-y-3 p-4 sm:p-6">
      <h2 className="font-display text-2xl">{title}</h2>
      <p className="text-sm text-muted-foreground">Envie uma lista de questões (múltipla escolha, Certo ou Errado, V/F ou discursiva). Você verá uma prévia antes de salvar.</p>
      {publicTags && <p className="text-sm text-muted-foreground">Opcional: inclua <code>tags</code> em cada questão, como uma lista de até {MAX_PUBLIC_TAGS} textos de até {MAX_PUBLIC_TAG_LENGTH} caracteres.</p>}
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={saving} onClick={() => input.current?.click()}>Enviar JSON</button>
        <button type="button" className="chip" onClick={downloadTemplate}>Baixar modelo .json</button>
      </div>
      {preview && (
        <div className="space-y-3 border-t border-border pt-3">
          <p className="text-sm">
            <strong>{preview.items.length}</strong> questões novas em <em>{preview.name}</em>
            {preview.repeated.length > 0 && (
              <>
                {" "}
                · <strong className="text-primary-text">{preview.repeated.length}</strong> repetidas
                serão ignoradas
              </>
            )}
          </p>
          {preview.repeated.length > 0 && (
            <ul className="max-h-48 space-y-2 overflow-auto text-sm">
              {preview.repeated.map((q, i) => (
                <li key={i} className="rounded border border-primary/50 p-2">
                  <p className="text-xs text-primary-text">Repetida — já existe no banco</p>
                  <p className="line-clamp-2">{q.statement}</p>
                </li>
              ))}
            </ul>
          )}
          <ul className="max-h-72 space-y-2 overflow-auto text-sm">
            {preview.items.map((q, i) => (
              <li key={i} className="rounded bg-muted p-2">
                <p className="text-xs text-muted-foreground">{i + 1}. {questionType(q)} · {q.area} · {q.subject}{q.instituicao ? ` · ${q.instituicao}` : ""}{q.ano ? ` · ${q.ano}` : ""}</p>
                <p className="line-clamp-2">{q.statement}</p>
                {publicTags && !!q.tags?.length && <p className="break-words text-xs text-muted-foreground">Tags: {q.tags.join(" · ")}</p>}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={saving} onClick={confirm}>{saving ? "Salvando…" : "Confirmar importação"}</button>
            <button type="button" className="chip" disabled={saving} onClick={() => setPreview(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
