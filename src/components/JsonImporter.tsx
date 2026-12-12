import { useRef, useState } from "react";
import { toast } from "sonner";
import { JSON_TEMPLATE, parseQuestionsJson, parseQuestionsMeta } from "@/lib/json-import";
import { MAX_PUBLIC_TAG_LENGTH, MAX_PUBLIC_TAGS } from "@/lib/public-tags";
import { questionType } from "@/lib/store";
import { reviewGroups, type StoredVersion } from "@/lib/duplicate-review";
import type { NewQuestion } from "@/lib/extract.functions";
import { Button } from "@/components/ui/button";
import { DuplicateComparison } from "./DuplicateComparison";

export type ImportItem = NewQuestion & { instituicao: string | null; ano: number | null };
type Group = ReturnType<typeof reviewGroups<ImportItem>>[number];
type Comparison = { group: number; challenger: number };
type Props = {
  onImport: (items: ImportItem[], fileName: string) => Promise<unknown>;
  onReplace?: (saved: StoredVersion, incoming: ImportItem) => Promise<void>;
  existing?: StoredVersion[];
  loadExisting?: (incoming: ImportItem[]) => Promise<StoredVersion[]>;
  title?: string;
  publicTags?: boolean;
};

export function JsonImporter({ onImport, onReplace, existing = [], loadExisting, title = "Importar arquivo JSON", publicTags = false }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const [preview, setPreview] = useState<{ name: string; groups: Group[] } | null>(null);
  const [comparisons, setComparisons] = useState<Comparison[]>([]);
  const [step, setStep] = useState<number | null>(null);
  const [winners, setWinners] = useState<Record<number, number>>({});
  const [choice, setChoice] = useState<0 | 1 | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  async function onFile(file: File) {
    setPreview(null);
    setStep(null);
    setWinners({});
    setChoice(null);
    setLoading(true);
    try {
      const raw = await file.text();
      const qs = parseQuestionsJson(raw, { publicTags });
      const meta = parseQuestionsMeta(raw);
      const items = qs.map((q, i) => ({ ...q, ...(meta[i] ?? { instituicao: null, ano: null }) }));
      const groups = reviewGroups(items, loadExisting ? await loadExisting(items) : existing);
      const pairs = groups.flatMap((entry, group) => entry.incoming.flatMap((_, challenger) =>
        entry.saved || challenger > 0 ? [{ group, challenger }] : []));
      setPreview({ name: file.name, groups });
      setComparisons(pairs);
      if (pairs.length) setStep(0);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao ler o arquivo");
    } finally {
      setLoading(false);
      if (input.current) input.current.value = "";
    }
  }

  const selected = (g: Group, i: number) => winners[i] ?? (g.saved ? -1 : 0);
  const challenge = step === null ? null : comparisons[step];
  const group = challenge && preview ? preview.groups[challenge.group] : null;
  const current = group && challenge ? selected(group, challenge.group) : -1;
  // Reopening the comparison starts with the last choice; never compare a copy with itself.
  const candidate = group && challenge
    ? challenge.challenger === current ? (group.saved ? -1 : 0) : challenge.challenger
    : -1;
  const left = group ? current < 0 ? group.saved : group.incoming[current] : null;
  const right = group ? candidate < 0 ? group.saved : group.incoming[candidate] : null;

  function advance(apply: boolean) {
    if (!challenge || step === null || (apply && choice === null)) return;
    if (apply && choice === 1) setWinners((old) => ({ ...old, [challenge.group]: candidate }));
    setChoice(null);
    setStep(step + 1 < comparisons.length ? step + 1 : null);
  }

  async function confirm() {
    if (!preview || running.current) return;
    running.current = true;
    setSaving(true);
    let replaced = 0;
    try {
      const fresh: ImportItem[] = [];
      for (const [i, g] of preview.groups.entries()) {
        const victor = selected(g, i);
        if (victor < 0) continue;
        const item = g.incoming[victor];
        if (!item) continue;
        if (g.saved) {
          if (!onReplace) continue;
          await onReplace(g.saved, item);
          replaced++;
        } else fresh.push(item);
      }
      // A cancelled or partially completed attempt can be retried without inserting two copies.
      const currentBank = fresh.length && loadExisting ? await loadExisting(fresh) : [];
      const toInsert = currentBank.length
        ? reviewGroups(fresh, currentBank).filter((g) => !g.saved).map((g) => g.incoming[0]!)
        : fresh;
      if (toInsert.length) await onImport(toInsert, preview.name);
      toast.success(`${toInsert.length} nova(s) · ${replaced} versão(ões) atualizada(s)`);
      setPreview(null);
    } catch (err) {
      toast.error((replaced ? `${replaced} atualização(ões) já salvas. ` : "") +
        (err instanceof Error ? err.message : "Erro ao importar"));
    } finally {
      running.current = false;
      setSaving(false);
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(JSON_TEMPLATE, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "modelo-questoes.json"; a.click();
    URL.revokeObjectURL(url);
  }

  const newItems = preview?.groups.flatMap((g, i) => g.saved ? [] : [g.incoming[selected(g, i)]!]) ?? [];
  const replacements = preview?.groups.filter((g, i) => g.saved && selected(g, i) >= 0).length ?? 0;
  return <div className="paper-card min-w-0 space-y-3 p-4 sm:p-6">
    <h2 className="font-display text-2xl">{title}</h2>
    <p className="text-sm text-muted-foreground">Envie a lista de questões. Você poderá comparar as versões antes de salvar.</p>
    {publicTags && <p className="text-sm text-muted-foreground">Opcional: inclua <code>tags</code> em cada questão, até {MAX_PUBLIC_TAGS} textos de {MAX_PUBLIC_TAG_LENGTH} caracteres.</p>}
    <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-primary" disabled={saving || loading} onClick={() => input.current?.click()}>{loading ? "Verificando repetidas…" : "Enviar JSON"}</button>
      <button type="button" className="chip" onClick={downloadTemplate}>Baixar modelo .json</button>
    </div>
    {preview && <div className="space-y-3 border-t border-border pt-3">
      <p className="text-sm"><strong>{newItems.length}</strong> questões novas em <em>{preview.name}</em> · {replacements} substituições escolhidas</p>
      {comparisons.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{comparisons.length} comparação(ões) de repetidas. Sem escolha, mantemos a versão já salva ou a primeira do arquivo.</span>
        <button type="button" className="chip" disabled={saving} onClick={() => { setChoice(null); setStep(0); }}>Comparar repetidas</button>
      </div>}
      <ul className="max-h-72 space-y-2 overflow-auto text-sm">
        {newItems.map((q, i) => <li key={i} className="rounded bg-muted p-2">
          <p className="text-xs text-muted-foreground">{i + 1}. {questionType(q)} · {q.area} · {q.subject}{q.instituicao ? ` · ${q.instituicao}` : ""}{q.ano ? ` · ${q.ano}` : ""}</p>
          <p className="line-clamp-2">{q.statement}</p>
          {publicTags && !!q.tags?.length && <p className="break-words text-xs text-muted-foreground">Tags: {q.tags.join(" · ")}</p>}
        </li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={saving} onClick={() => void confirm()}>{saving ? "Salvando…" : "Confirmar importação"}</button>
        <button type="button" className="chip" disabled={saving} onClick={() => setPreview(null)}>Cancelar</button>
      </div>
    </div>}
    {left && right && step !== null && <DuplicateComparison left={left} right={right}
      labels={[current < 0 ? "A versão do banco" : `A versão ${current + 1} do arquivo`, candidate < 0 ? "A versão do banco" : `A versão ${candidate + 1} do arquivo`]}
      choice={choice} onChoose={setChoice} onClose={() => setStep(null)}
      summary={`${step + 1} de ${comparisons.length}. Nenhuma escolha altera o banco até você confirmar a importação.`}>
      {group?.saved && <p className="w-full text-xs text-muted-foreground">Se escolher o arquivo, os dados enviados atualizam a questão existente sem perder seu histórico. Campos ausentes não apagam informações já salvas.</p>}
      <Button variant="outline" type="button" onClick={() => advance(false)}>Pular comparação</Button>
      <Button type="button" disabled={choice === null} onClick={() => advance(true)}>Confirmar escolha</Button>
    </DuplicateComparison>}
  </div>;
}
