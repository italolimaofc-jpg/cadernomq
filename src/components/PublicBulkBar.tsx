import { useState } from "react";
import { toast } from "sonner";
import { SaveNotebookBatch } from "@/components/SaveNotebookBatch";

type Patch = { area?: string; subject?: string; instituicao?: string | null; ano?: number | null };

type AdminActions = { update: (ids: string[], patch: Patch) => Promise<void>; remove: (ids: string[]) => Promise<void> };

/** Notebook links are personal; database mutations on the bank remain admin-only. */
export function PublicBulkBar({ ids, onDone, adminActions }: {
  ids: string[]; onDone: () => void; adminActions: AdminActions | undefined;
}) {
  const [v, setV] = useState({ area: "", subject: "", instituicao: "", ano: "" });
  const run = async (fn: () => Promise<void>, msg: string) => {
    try { await fn(); toast.success(msg); } catch (e) { toast.error(e instanceof Error ? e.message : "Erro"); }
  };
  const field = (k: keyof typeof v, ph: string, patch: () => Patch, msg: string) => adminActions && (
    <>
      <input
        className="tag-input w-28"
        aria-label={ph}
        placeholder={ph}
        value={v[k]}
        onChange={(e) => setV({ ...v, [k]: e.target.value })}
      />
      <button className="chip" disabled={!v[k].trim()} onClick={() => run(() => adminActions.update(ids, patch()), msg).then(() => setV((p) => ({ ...p, [k]: "" })))}>Aplicar</button>
    </>
  );
  return (
    <div className="paper-card mx-auto flex max-w-3xl flex-wrap items-center gap-2 p-3 text-sm">
      <span className="font-semibold">{ids.length} selecionada(s)</span>
      <SaveNotebookBatch bank="public" ids={ids} />
      {field("area", "Nova área", () => ({ area: v.area.trim() }), "Área alterada")}
      {field("subject", "Novo assunto", () => ({ subject: v.subject.trim() }), "Assunto alterado")}
      {field("instituicao", "Instituição", () => ({ instituicao: v.instituicao.trim() }), "Instituição alterada")}
      {field("ano", "Ano", () => ({ ano: Number(v.ano) || null }), "Ano alterado")}
      {adminActions && <button className="chip text-destructive" onClick={() => confirm(`Excluir ${ids.length} questão(ões) do banco público?`) && run(() => adminActions.remove(ids), "Questões excluídas").then(onDone)}>Excluir</button>}
      <button className="ml-auto text-muted-foreground underline" onClick={onDone}>Limpar seleção</button>
    </div>
  );
}
