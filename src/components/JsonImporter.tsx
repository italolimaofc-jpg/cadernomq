import type { ExamTaxonomy } from "@/lib/exam-taxonomy";
import { useEffect, useId, useRef, useState } from "react";
import { Download, FileJson, Upload } from "lucide-react";
import { toast } from "sonner";
import { JSON_TEMPLATE, parseQuestionsJson, parseQuestionsMeta } from "@/lib/json-import";
import { MAX_PUBLIC_TAG_LENGTH, MAX_PUBLIC_TAGS } from "@/lib/public-tags";
import { questionType } from "@/lib/store";
import { fingerprint } from "@/lib/duplicates";
import { reviewGroups, type StoredVersion } from "@/lib/duplicate-review";
import type { NewQuestion } from "@/lib/extract.functions";
import { Button } from "@/components/ui/button";
import { DuplicateComparison } from "./DuplicateComparison";
import { fetchTaxonomyV2 } from "@/lib/canonical-taxonomy";
import { auditTaxonomyImport, type ImportTaxonomyReview } from "@/lib/taxonomy-import-review";

export type ImportItem = NewQuestion & ExamTaxonomy & { instituicao: string | null; ano: number | null };
type Group = ReturnType<typeof reviewGroups<ImportItem>>[number];
type Comparison = { group: number; challenger: number };
type BatchFeedback = { applied: number; skipped: number };
type Props = {
  onImport: (items: ImportItem[], fileName: string) => Promise<unknown>;
  onReplace?: (saved: StoredVersion, incoming: ImportItem) => Promise<void>;
  onReplaceMany?: (items: { saved: StoredVersion; incoming: ImportItem }[], onProgress: (updated: number, unchanged: number) => void) => Promise<void>;
  existing?: StoredVersion[];
  loadExisting?: (incoming: ImportItem[]) => Promise<StoredVersion[]>;
  loadSavedVersions?: (ids: string[]) => Promise<StoredVersion[]>;
  recheckExisting?: (incoming: ImportItem[]) => Promise<StoredVersion[]>;
  onWritesSettled?: () => Promise<void>;
  title?: string;
  publicTags?: boolean;
  presentation?: "default" | "admin";
};

export function JsonImporter({ onImport, onReplace, onReplaceMany, existing = [], loadExisting, loadSavedVersions, recheckExisting = loadExisting, onWritesSettled, title = "Importar arquivo JSON", publicTags = false, presentation = "default" }: Props) {
  const batchSelectId = useId();
  const input = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const [preview, setPreview] = useState<{ name: string; groups: Group[] } | null>(null);
  const [comparisons, setComparisons] = useState<Comparison[]>([]);
  const [step, setStep] = useState<number | null>(null);
  const [winners, setWinners] = useState<Record<number, number>>({});
  const [choice, setChoice] = useState<0 | 1 | null>(null);
  const [batchVersion, setBatchVersion] = useState("");
  const [batchFeedback, setBatchFeedback] = useState<BatchFeedback | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedDetails, setSavedDetails] = useState<StoredVersion | null>(null);
  const [taxonomyReview, setTaxonomyReview] = useState<ImportTaxonomyReview | null>(null);
  const [taxonomyAvailable, setTaxonomyAvailable] = useState(true);
  const [keepPendingLabels, setKeepPendingLabels] = useState(false);

  async function onFile(file: File) {
    setFailure("");
    setPreview(null);
    setSavedDetails(null);
    setTaxonomyReview(null);
    setTaxonomyAvailable(true);
    setKeepPendingLabels(false);
    setStep(null);
    setWinners({});
    setChoice(null);
    setBatchVersion("");
    setBatchFeedback(null);
    setLoading(true);
    try {
      const raw = await file.text();
      const qs = parseQuestionsJson(raw, { publicTags });
      const meta = parseQuestionsMeta(raw, publicTags);
      const items = qs.map((q, i) => ({ ...q, ...(meta[i] ?? { instituicao: null, ano: null }) }));
      const catalogPromise = publicTags ? fetchTaxonomyV2().catch(() => null) : Promise.resolve(null);
      const [catalog, saved] = await Promise.all([catalogPromise, loadExisting ? loadExisting(items) : existing]);
      if (publicTags) {
        setTaxonomyAvailable(Boolean(catalog));
        if (catalog) setTaxonomyReview(auditTaxonomyImport(raw, items, catalog));
      }
      const groups = reviewGroups(items, saved);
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
  const needsDetails = !!loadSavedVersions && !!group?.saved && (current < 0 || candidate < 0);
  const savedVersion = needsDetails && savedDetails?.id === group?.saved?.id ? savedDetails : group?.saved;
  const pendingDetails = needsDetails && savedDetails?.id !== group?.saved?.id;
  useEffect(() => {
    if (!pendingDetails || !loadSavedVersions || !group?.saved) return;
    let active = true;
    const expected = group.saved;
    void loadSavedVersions([expected.id]).then(([row]) => {
      if (!active) return;
      if (!row || fingerprint(row) !== fingerprint(expected)) throw new Error("A versão do banco mudou. Abra o arquivo novamente.");
      setSavedDetails(row);
    }).catch((error: unknown) => {
      if (active) {
        setStep(null);
        toast.error(error instanceof Error ? error.message : "Não foi possível carregar a comparação.");
      }
    });
    return () => { active = false; };
  }, [pendingDetails, loadSavedVersions, group?.saved]);
  const left = group ? current < 0 ? savedVersion : group.incoming[current] : null;
  const right = group ? candidate < 0 ? savedVersion : group.incoming[candidate] : null;

  const duplicateGroups = preview?.groups.filter((g) => g.saved || g.incoming.length > 1) ?? [];
  const canKeepBank = duplicateGroups.some((g) => g.saved);
  const fileVersionCount = duplicateGroups.reduce((count, g) =>
    g.saved && !onReplace ? count : Math.max(count, g.incoming.length), 0);
  const batchTarget = batchVersion === "" ? null : Number(batchVersion);
  const batchChoices = preview && batchTarget !== null
    ? preview.groups.flatMap((g, index) => {
      if (!g.saved && g.incoming.length < 2) return [];
      const available = batchTarget < 0 ? !!g.saved : !!g.incoming[batchTarget] && (!g.saved || !!onReplace);
      return available ? [[index, batchTarget] as const] : [];
    })
    : [];

  function applyBatch() {
    if (!batchChoices.length || running.current) return;
    setWinners((old) => ({ ...old, ...Object.fromEntries(batchChoices) }));
    setBatchFeedback({ applied: batchChoices.length, skipped: duplicateGroups.length - batchChoices.length });
    setChoice(null);
    setStep(null);
  }

  const batchControls = comparisons.length > 0 && (
    <fieldset disabled={saving} className="w-full min-w-0 rounded-lg border border-border p-3 text-sm">
      <legend className="px-1 font-medium">Escolher versão em lote</legend>
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={batchSelectId}>Versão para as repetidas</label>
        <select id={batchSelectId} className="min-h-11 min-w-0 max-w-full rounded-md border border-border bg-background px-2"
          value={batchVersion} onChange={(event) => setBatchVersion(event.target.value)}>
          <option value="">Escolha uma versão</option>
          {canKeepBank && <option value="-1">Manter a versão do banco</option>}
          {Array.from({ length: fileVersionCount }, (_, i) =>
            <option key={i} value={i}>Usar a versão {i + 1} do arquivo</option>)}
        </select>
        <Button variant="outline" type="button" disabled={!batchChoices.length} onClick={applyBatch}>
          Aplicar às repetidas
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {batchTarget === null
          ? "A escolha substitui as seleções individuais nos grupos em que essa versão existe. Os demais ficam como estão."
          : `Aplica a ${batchChoices.length} de ${duplicateGroups.length} grupos. Grupos sem essa versão ficam como estão.`}
        {" "}As escolhas desta prévia só serão gravadas ao confirmar a importação.
      </p>
    </fieldset>
  );

  function advance(apply: boolean) {
    if (!challenge || step === null || (apply && choice === null)) return;
    if (apply && choice === 1) setWinners((old) => ({ ...old, [challenge.group]: candidate }));
    setChoice(null);
    setStep(step + 1 < comparisons.length ? step + 1 : null);
  }

  async function confirm() {
    if (!preview || running.current) return;
    if (taxonomyReview?.pending.length && !keepPendingLabels) {
      toast.error("Revise as pendências taxonômicas ou confirme a preservação dos rótulos originais.");
      return;
    }
    running.current = true;
    setSaving(true);
    setFailure("");
    let phase = "atualização das questões existentes";
    let replaced = 0;
    let unchanged = 0;
    let writeAttempted = false;
    try {
      const fresh: ImportItem[] = [];
      const replacements: { saved: StoredVersion; incoming: ImportItem }[] = [];
      for (const [i, g] of preview.groups.entries()) {
        const victor = selected(g, i);
        if (victor < 0) continue;
        const item = g.incoming[victor];
        if (!item) continue;
        if (g.saved) {
          if (!onReplace) continue;
          writeAttempted = true;
          if (onReplaceMany) replacements.push({ saved: g.saved, incoming: item });
          else {
            await onReplace(g.saved, item);
            replaced++;
          }
        } else fresh.push(item);
      }
      if (replacements.length && onReplaceMany) {
        await onReplaceMany(replacements, (updated, same) => {
          replaced += updated;
          unchanged += same;
        });
      }
      // A cancelled or partially completed attempt can be retried without inserting two copies.
      phase = "conferência das questões novas";
      const currentBank = fresh.length && recheckExisting ? await recheckExisting(fresh) : [];
      const toInsert = currentBank.length
        ? reviewGroups(fresh, currentBank).filter((g) => !g.saved).map((g) => g.incoming[0]!)
        : fresh;
      if (toInsert.length) {
        writeAttempted = true;
        phase = "gravação das questões novas";
        await onImport(toInsert, preview.name);
      }
      toast.success(`${toInsert.length} nova(s) · ${replaced} versão(ões) atualizada(s)${unchanged ? ` · ${unchanged} sem alterações` : ""}`);
      setPreview(null);
    } catch (err) {
      setFailure(`Importação interrompida durante a ${phase}. Atualizações confirmadas nesta tentativa: ${replaced}. ` +
        (writeAttempted ? "Confira o banco antes de tentar novamente. A última gravação pode ter sido parcial." : "Nenhuma gravação iniciada."));
      toast.error((replaced ? `${replaced} atualização(ões) já salvas. ` : "") +
        (err instanceof Error ? err.message : "Erro ao importar"));
    } finally {
      // A failed batch can already have committed previous chunks.
      if (writeAttempted && onWritesSettled) {
        try { await onWritesSettled(); }
        catch {
          setFailure(previous => (previous || "Gravação concluída.") + " Falha ao atualizar a lista. Recarregue o banco para conferir.");
        }
      }
      running.current = false;
      setSaving(false);
    }
  }

  function downloadTaxonomyReview() {
    if (!taxonomyReview) return;
    const blob = new Blob([JSON.stringify(taxonomyReview, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "pendencias-taxonomia.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(JSON_TEMPLATE, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "modelo-questoes.json"; a.click();
    URL.revokeObjectURL(url);
  }

  const newItems = preview?.groups.flatMap((g, i) => g.saved ? [] : [g.incoming[selected(g, i)]!]) ?? [];
  const replacements = preview?.groups.filter((g, i) => g.saved && selected(g, i) >= 0).length ?? 0;
  const admin = presentation === "admin";
  const fileActions = (
    <div className={admin ? "public-admin-import-actions" : "flex flex-wrap gap-2"}>
      <button type="button" className={admin ? "public-admin-upload" : "btn-primary"} disabled={saving || loading} onClick={() => input.current?.click()}>
        {admin && <Upload className="size-4" aria-hidden="true" />}
        {loading ? "Verificando repetidas…" : "Enviar JSON"}
      </button>
      <button type="button" className={admin ? "public-admin-download" : "chip"} onClick={downloadTemplate}>
        {admin && <Download className="size-4" aria-hidden="true" />}
        Baixar modelo .json
      </button>
    </div>
  );
  return <div className={admin ? "public-admin-import min-w-0" : "paper-card min-w-0 space-y-3 p-4 sm:p-6"}>
    {admin ? (
      <div className="public-admin-import-header">
        <span className="public-admin-accent-icon"><FileJson aria-hidden="true" /></span>
        <div className="public-admin-import-copy min-w-0 flex-1">
          <h2 className="font-display text-xl font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">Compare as versões antes de salvar.</p>
          {publicTags && <p className="text-xs text-muted-foreground">Até {MAX_PUBLIC_TAGS} tags por questão, com {MAX_PUBLIC_TAG_LENGTH} caracteres cada.</p>}
        </div>
        {fileActions}
      </div>
    ) : <>
      <h2 className="font-display text-2xl">{title}</h2>
      <p className="text-sm text-muted-foreground">Envie a lista de questões. Você poderá comparar as versões antes de salvar.</p>
      {publicTags && <p className="text-sm text-muted-foreground">Opcional: inclua <code>tags</code> em cada questão, até {MAX_PUBLIC_TAGS} textos de {MAX_PUBLIC_TAG_LENGTH} caracteres.</p>}
      {fileActions}
    </>}
    <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
    {failure && <p role="alert" className="rounded-lg border border-destructive p-3 text-sm">{failure}</p>}
    {preview && <div className="mt-3 space-y-3 border-t border-border pt-3">
      <p className="text-sm"><strong>{newItems.length}</strong> {newItems.length === 1 ? "questão nova" : "questões novas"} em <em className="[overflow-wrap:anywhere]">{preview.name}</em> · {replacements} {replacements === 1 ? "substituição escolhida" : "substituições escolhidas"}</p>
      {publicTags && !taxonomyAvailable && <p role="status" className="text-xs text-muted-foreground">Catálogo canônico temporariamente indisponível. Os rótulos do arquivo serão preservados, sem reclassificação automática.</p>}
      {!!taxonomyReview?.pending.length && <details open className="rounded-lg border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">{taxonomyReview.pending.length} classificação(ões) pendente(s) de revisão editorial</summary>
        <p className="mt-2 text-xs text-muted-foreground">A importação não altera os rótulos do arquivo. Baixe a fila com os registros originais, motivos e sugestões (não são decisões clínicas).</p>
        <ul className="mt-2 max-h-36 overflow-auto space-y-1 text-xs">
          {taxonomyReview.pending.slice(0, 20).map(row => <li key={row.sourceIndex}>
            {row.sourceIndex}. {row.original.area} · {row.original.subject}: {row.reason}
            {!!row.suggestions.length && <> Sugestões: {row.suggestions.map(s => s.area + " · " + s.subject).join("; ")}.</>}
          </li>)}
        </ul>
        {taxonomyReview.pending.length > 20 && <p className="mt-1 text-xs">A fila completa está no arquivo de pendências.</p>}
        <button type="button" className="chip mt-2" onClick={downloadTaxonomyReview}>Baixar fila de revisão</button>
        <label className="mt-3 flex items-start gap-2">
          <input type="checkbox" checked={keepPendingLabels} onChange={event => setKeepPendingLabels(event.target.checked)} disabled={saving} />
          Preservar os rótulos originais das pendências, sem reclassificação.
        </label>
      </details>}
      {comparisons.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{comparisons.length} {comparisons.length === 1 ? "comparação" : "comparações"} de repetidas. Sem escolha, mantemos a versão já salva ou a primeira do arquivo.</span>
        <button type="button" className="chip" disabled={saving} onClick={() => { setChoice(null); setStep(0); }}>Comparar repetidas</button>
      </div>}
      {(step === null || pendingDetails) && batchControls}
      {pendingDetails && <p role="status" className="text-sm text-muted-foreground">Carregando a comparação… <button type="button" className="chip" onClick={() => setStep(null)}>Fechar comparação</button></p>}
      {batchFeedback && <p role="status" className="text-sm text-muted-foreground">
        Escolha em lote aplicada a {batchFeedback.applied} grupos.
        {batchFeedback.skipped > 0 && ` ${batchFeedback.skipped} sem essa versão mantiveram a escolha anterior.`}
        {" "}Você ainda pode revisar uma por uma antes de importar.
      </p>}
      <ul className="max-h-72 space-y-2 overflow-auto text-sm">
        {newItems.map((q, i) => <li key={i} className="rounded bg-muted p-2">
          <p className="text-xs text-muted-foreground">{i + 1}. {questionType(q)} · {q.area} · {q.subject}{q.instituicao ? ` · ${q.instituicao}` : ""}{q.ano ? ` · ${q.ano}` : ""}</p>
          <p className="line-clamp-2">{q.statement}</p>
          {publicTags && !!q.tags?.length && <p className="break-words text-xs text-muted-foreground">Tags: {q.tags.join(" · ")}</p>}
        </li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={saving || Boolean(taxonomyReview?.pending.length && !keepPendingLabels)} onClick={() => void confirm()}>{saving ? "Salvando…" : "Confirmar importação"}</button>
        <button type="button" className="chip" disabled={saving} onClick={() => setPreview(null)}>Cancelar</button>
      </div>
    </div>}
    {left && right && step !== null && !pendingDetails && <DuplicateComparison key={step} left={left} right={right}
      labels={[current < 0 ? "A versão do banco" : `A versão ${current + 1} do arquivo`, candidate < 0 ? "A versão do banco" : `A versão ${candidate + 1} do arquivo`]}
      choice={choice} onChoose={setChoice} onClose={() => setStep(null)}
      summary={`${step + 1} de ${comparisons.length}. A escolha vale só na prévia. “Confirmar importação” grava no banco.`}
      extras={<details className="max-h-[26dvh] shrink-0 overflow-auto text-sm">
        <summary className="min-h-11 cursor-pointer py-3">Opções em lote e histórico</summary>
        {group?.saved && <p className="mb-2 text-xs text-muted-foreground">A versão do arquivo preserva o histórico e os campos ausentes da questão existente.</p>}
        {batchControls}
      </details>}>
      <Button variant="outline" type="button" onClick={() => advance(false)}>Pular comparação</Button>
      <Button type="button" disabled={choice === null} onClick={() => advance(true)}>Confirmar escolha</Button>
    </DuplicateComparison>}
  </div>;
}
