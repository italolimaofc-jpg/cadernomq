import { MODALIDADE_LABELS, type ExamTaxonomy, type Modalidade } from "@/lib/exam-taxonomy";
import { useId, useState } from "react";
import { CheckSquare, ChevronDown, SlidersHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SaveNotebookBatch } from "@/components/SaveNotebookBatch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { fetchTaxonomyV2, taxonomyIndex } from "@/lib/canonical-taxonomy";

type Patch = ExamTaxonomy & { area?: string; subject?: string; instituicao?: string | null; ano?: number | null };
type AdminActions = { update: (ids: string[], patch: Patch) => Promise<void>; remove: (ids: string[]) => Promise<void> };

const EMPTY_FIELDS = { area: "", subject: "", instituicao: "", ano: "", modalidade: "", especialidade_prova: "", subtipo_prova: "" };
const FIELDS = [
  { name: "area", label: "Nova área" },
  { name: "subject", label: "Novo assunto" },
  { name: "instituicao", label: "Instituição" },
  { name: "ano", label: "Ano" },
] as const;

/** Notebook links are personal; database mutations on the bank remain admin-only. */
export function PublicBulkBar({ ids, onDone, adminActions }: {
  ids: string[]; onDone: () => void; adminActions: AdminActions | undefined;
}) {
  const panelId = useId();
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(EMPTY_FIELDS);
  const [busy, setBusy] = useState<"update" | "remove" | null>(null);
  const [taxonomyWarning, setTaxonomyWarning] = useState<{ key: string; reason: string; suggestions: string[] } | null>(null);
  const [confirmedTaxonomy, setConfirmedTaxonomy] = useState<string | null>(null);
  const areaSubjectKey = JSON.stringify([v.area.trim(), v.subject.trim()]);
  const count = ids.length;
  const hasChanges = Object.values(v).some(value => value.trim());

  const apply = async () => {
    if (!adminActions || busy || !count || !hasChanges) return;
    const patch: Patch = {};
    if (v.area.trim()) patch.area = v.area.trim();
    if (v.subject.trim()) patch.subject = v.subject.trim();
    if (v.instituicao.trim()) patch.instituicao = v.instituicao.trim();
    if(v.modalidade) patch.modalidade=v.modalidade==="nao_identificada"?null:v.modalidade as Modalidade;
    if(v.modalidade==="r_mais"){ if(v.especialidade_prova.trim()) patch.especialidade_prova=v.especialidade_prova.trim(); if(v.subtipo_prova) patch.subtipo_prova=v.subtipo_prova as NonNullable<ExamTaxonomy["subtipo_prova"]>; }
    if (v.ano.trim()) {
      const year = Number(v.ano);
      if (!Number.isInteger(year) || year < 1 || year > 9999) {
        toast.error("Informe um ano válido.");
        return;
      }
      patch.ano = year;
    }
    setBusy("update");
    try {
      if ((patch.area || patch.subject) && confirmedTaxonomy !== areaSubjectKey) {
        const catalog = await fetchTaxonomyV2().catch(() => null);
        if (catalog) {
          const review = patch.area && patch.subject
            ? taxonomyIndex(catalog).review({area:patch.area, subject:patch.subject}) : null;
          if (!review || review.kind !== "canonical") {
            setTaxonomyWarning({
              key: areaSubjectKey,
              reason: review?.reason ?? "O par final depende da classificação atual de cada questão. Confira antes de alterar apenas uma parte.",
              suggestions: review?.suggestions.map(s => s.area + " · " + s.subject) ?? [],
            });
            return;
          }
        }
      }
      await adminActions.update(ids, patch);
      setV(EMPTY_FIELDS);
      setTaxonomyWarning(null);
      setConfirmedTaxonomy(null);
      toast.success("Questões atualizadas.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar as questões.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!adminActions || busy || !count || !confirm(
      count === 1
        ? "Excluir a questão selecionada do Banco Público?"
        : `Excluir ${count} questões selecionadas do Banco Público?`,
    )) return;
    setBusy("remove");
    try {
      await adminActions.remove(ids);
      toast.success(count === 1 ? "Questão excluída." : "Questões excluídas.");
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir as questões.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Ações da seleção" className="paper-card min-w-0 overflow-hidden text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-3 sm:px-4">
        <p role="status" className="flex items-center gap-2 font-semibold tabular-nums">
          <CheckSquare className="size-4 shrink-0 text-primary-text" aria-hidden="true" />
          {count.toLocaleString("pt-BR")} {count === 1 ? "questão selecionada" : "questões selecionadas"}
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SaveNotebookBatch bank="public" ids={ids} />
          {adminActions && (
            <Button type="button" variant="outline" className="min-h-11"
              aria-expanded={open} aria-controls={panelId} disabled={!!busy}
              onClick={() => setOpen(prev => !prev)}>
              <SlidersHorizontal aria-hidden="true" />
              Editar em lote
              <ChevronDown aria-hidden="true" className={cn("transition-transform motion-reduce:transition-none", open && "rotate-180")} />
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" className="min-h-11 text-muted-foreground"
            disabled={!!busy} onClick={onDone}>
            Limpar seleção
          </Button>
        </div>
      </div>
      {adminActions && (
        <div id={panelId} hidden={!open} className="border-t border-border bg-background/40 p-3 sm:p-4">
          {open && (
            <form aria-labelledby={headingId} className="space-y-4" onSubmit={event => {
              event.preventDefault();
              void apply();
            }}>
              <div>
                <h3 id={headingId} className="font-semibold">Editar dados das questões</h3>
                <p className="mt-1 text-muted-foreground">Campos em branco mantêm os valores atuais.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {FIELDS.map(({ name, label }) => (
                  <label key={name} className="grid min-w-0 gap-1.5 font-medium">
                    {label}
                    <Input
                      value={v[name]}
                      disabled={!!busy}
                      onChange={event => setV(previous => ({ ...previous, [name]: event.target.value }))}
                      {...(name === "ano" ? { type: "number", inputMode: "numeric", min: 1, max: 9999, step: 1 } as const : {})}
                    />
                  </label>
                ))}
                <label className="grid min-w-0 gap-1.5 font-medium">Modalidade
                  <select className="field" aria-label="Modalidade em lote" value={v.modalidade} disabled={!!busy} onChange={e=>setV(previous=>({...previous,modalidade:e.target.value,especialidade_prova:"",subtipo_prova:""}))}>
                    <option value="">Manter atual</option>
                    {Object.entries(MODALIDADE_LABELS).map(([k,label])=><option value={k} key={k}>{k==="r_mais"?"R+":label}</option>)}
                  </select>
                </label>
                {v.modalidade==="r_mais" && <>
                  <label className="grid min-w-0 gap-1.5 font-medium">Especialidade R+<Input value={v.especialidade_prova} onChange={e=>setV(p=>({...p,especialidade_prova:e.target.value}))}/></label>
                  <label className="grid min-w-0 gap-1.5 font-medium">Subtipo R+
                    <select className="field" value={v.subtipo_prova} onChange={e=>setV(p=>({...p,subtipo_prova:e.target.value}))}><option value="">Manter atual</option><option value="pre_requisito">Pré-requisito</option><option value="ano_adicional">Ano adicional</option><option value="area_atuacao">Área de atuação</option></select>
                  </label>
                </>}
              </div>
              {taxonomyWarning?.key === areaSubjectKey && <div className="rounded-lg border border-border p-3 space-y-1">
                <p>{taxonomyWarning.reason}</p>
                {!!taxonomyWarning.suggestions.length && <p className="text-xs">Sugestões: {taxonomyWarning.suggestions.join("; ")}.</p>}
                <label className="flex items-start gap-2"><input type="checkbox" checked={confirmedTaxonomy === areaSubjectKey} onChange={event => setConfirmedTaxonomy(event.target.checked ? areaSubjectKey : null)} />Preservar os valores informados, sem reclassificação automática.</label>
              </div>}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <Button type="button" variant="ghost" className="min-h-11 text-destructive hover:text-destructive"
                  disabled={!!busy} onClick={() => void remove()}>
                  <Trash2 aria-hidden="true" />
                  {busy === "remove" ? "Excluindo…" : "Excluir do banco"}
                </Button>
                <Button type="submit" className="min-h-11" disabled={!!busy || !hasChanges}>
                  {busy === "update" ? "Aplicando…" : "Aplicar alterações"}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
