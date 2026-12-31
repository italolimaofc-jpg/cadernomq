import { LoadingBlock } from "@/components/ui/skeleton";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { BookmarkPlus, ChevronLeft, ChevronRight, ListPlus, LoaderCircle, Minus, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { FacetPicker } from "@/components/FacetPicker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  batchFilters, batchNeedsConfirmation, batchQuestionKey,
  NOTEBOOK_BATCH_PAGE_SIZE, NotebookBatchError, notebookBankLabels, notebookProgressLabels,
  notebookQuestionTypes, useApplyNotebookBatch, useNotebookBatchFacets, useNotebookBatchPreview,
  type BatchFacets, type BatchFilters, type BatchRequest, type BatchRow, type BatchSelection,
} from "@/lib/notebook-batch";
import { useNotebookGallery, validNotebookName, type NotebookBank } from "@/lib/notebooks";
import { cleanSearch } from "@/lib/public-query";
import { useIsMobile } from "@/hooks/use-mobile";
import { isNativeShell } from "@/lib/platform";
import { registerNativeBack } from "@/lib/native-back";

type Props = {
  userId: string;
  notebook?: { id: string; name: string };
  remove?: boolean;
  bank?: NotebookBank;
  initialFilters?: BatchFilters;
  initialIds?: readonly string[];
  compactTrigger?: boolean;
};

type Mode = "individual" | "bulk" | "custom";
const modes: Record<Mode, string> = {
  individual: "Seleção individual",
  bulk: "Adicionar em massa",
  custom: "Seleção personalizada",
};
const modeSelection: Record<Mode, BatchSelection["mode"]> = {
  individual: "manual", bulk: "all", custom: "quantity",
};
const progress = { unanswered: "Não respondida", right: "Acertada", wrong: "Errada", partial: "Parcial" };
const NEW_NOTEBOOK = "new";
const format = (count: number) => count.toLocaleString("pt-BR");
const questionLabel = (count: number) => format(count) + (count === 1 ? " questão" : " questões");

export function NotebookBatchDialog(props: Props) {
  const [open, setOpen] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    if (open && isNativeShell) return registerNativeBack(() => { if (!pending.current) setOpen(false); });
    return undefined;
  }, [open]);
  const label = props.remove ? "Remover questões" : props.initialIds ? "Salvar em caderno"
    : props.bank ? "Adicionar em massa a um caderno" : "Adicionar questões";
  const Icon = props.remove ? Minus : props.bank ? BookmarkPlus : ListPlus;
  return (
    <Dialog open={open} onOpenChange={next => { if (!pending.current) setOpen(next); }}>
      <DialogTrigger asChild>
        <Button type="button" variant={props.notebook && !props.remove ? "default" : "outline"} className="min-h-11" aria-label={props.compactTrigger ? label : undefined} title={props.compactTrigger ? label : undefined}>
          <Icon aria-hidden="true" /> {props.compactTrigger ? "Adicionar em massa" : label}
        </Button>
      </DialogTrigger>
      {open && <NotebookBatchForm {...props} label={label} pending={pending} close={() => setOpen(false)} />}
    </Dialog>
  );
}

function NotebookBatchForm({
  userId, notebook, bank, remove = false, initialFilters, initialIds, pending, close, label,
}: Props & { pending: RefObject<boolean>; close: () => void; label: string }) {
  const modeGroup = useId();
  const mobile = useIsMobile();
  const confirmationId = useId();
  const [mode, setMode] = useState<Mode>(bank && !initialIds ? "bulk" : "individual");
  const [selection, setSelection] = useState<BatchSelection>(() => ({
    mode: bank && !initialIds ? "all" : "manual",
    keys: bank && initialIds ? [...new Set(initialIds.map(id => batchQuestionKey(bank, id)))] : [],
  }));
  const [filters, setFilters] = useState<BatchFilters>(() => ({ ...initialFilters, ...(bank ? { banks: [bank] } : {}) }));
  const [search, setSearch] = useState(filters.search ?? "");
  const [page, setPage] = useState(0);
  const [choice, setChoice] = useState("");
  const [name, setName] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [retry, setRetry] = useState<BatchRequest>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const apply = useApplyNotebookBatch(userId);
  const gallery = useNotebookGallery(userId, !notebook);
  const destination = notebook ?? gallery.data?.find(item => choice ? item.id === choice : item.isDefault);
  const isNew = choice === NEW_NOTEBOOK;
  const target = { notebookId: destination?.id ?? null, remove };
  const query = cleanSearch(search).replace(/\\/g, " ").trim();
  const appliedFilters = batchFilters({ ...filters, search: query.length >= 3 ? query : undefined });
  const plan = { ...target, filters: appliedFilters, selection };
  const rangeError = !!filters.yearFrom && !!filters.yearTo && filters.yearFrom > filters.yearTo;
  const facets = useNotebookBatchFacets(userId, target, filters.banks ?? []);
  const preview = useNotebookBatchPreview(userId, plan, page, !rangeError && (!!destination || isNew));
  const result = preview.data;
  const count = result?.selected ?? 0;
  const affected = result ? (remove ? result.existing : count - result.existing) : 0;
  const pages = Math.max(1, Math.ceil((result?.total ?? 0) / NOTEBOOK_BATCH_PAGE_SIZE));
  const needsConfirmation = !!result && batchNeedsConfirmation(remove, appliedFilters, result.total, count);
  const confirmationKey = result?.token ?? "";
  const confirmationChecked = confirmed === confirmationKey && !!confirmationKey;
  const locked = busy || !!retry;

  function updateFilters(next: BatchFilters) {
    setFilters(next);
    setPage(0);
    setConfirmed("");
  }

  function updateSelection(next: BatchSelection) {
    setSelection(next);
    setConfirmed("");
    setError("");
  }

  function changeStrategy(next: BatchSelection["mode"]) {
    setPage(0);
    updateSelection({
      ...selection,
      mode: next,
      keys: [],
      ...(next === "quantity" || next === "random"
        ? { quantity: selection.quantity ?? 20, seed: next === "random" ? crypto.randomUUID() : undefined }
        : { quantity: undefined, seed: undefined }),
    });
  }

  async function submit() {
    if (pending.current) return;
    let request = retry;
    if (!request) {
      if (!result || preview.isFetching || !affected || (needsConfirmation && !confirmationChecked)) return;
      let newName: string | null = null;
      try {
        if (isNew) newName = validNotebookName(name);
      } catch (cause) {
        setError((cause as Error).message);
        return;
      }
      request = {
        ...plan,
        newName,
        token: result.token,
        confirmed: confirmationChecked,
        operationId: crypto.randomUUID(),
      };
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await apply(request);
      if (saved.affected === 0) toast.info("Nenhum vínculo foi alterado.");
      else toast.success(remove
        ? questionLabel(saved.affected) + (saved.affected === 1 ? " removida do caderno." : " removidas do caderno.")
        : questionLabel(saved.affected) + (saved.affected === 1 ? " adicionada ao caderno." : " adicionadas ao caderno."));
      close();
    } catch (cause) {
      const batchError = cause instanceof NotebookBatchError ? cause : null;
      setError(batchError?.message ?? "A operação não pôde ser confirmada. Tente novamente.");
      setRetry(batchError && !batchError.retryable ? undefined : request);
      if (batchError?.stale) {
        setConfirmed("");
        void preview.refetch();
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const action = remove ? "Remover" : "Adicionar";
  const selectedKeys = new Set(selection.keys);
  const canCheck = selection.mode === "all" || selection.mode === "manual";

  return (
    <DialogContent className="grid h-[min(54rem,calc(100dvh-1rem))] w-[calc(100%_-_1rem)] max-w-5xl grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0">
      <DialogHeader className="border-b border-border px-4 py-3 pr-14 sm:px-6 sm:pr-14">
        <DialogTitle>{label}</DialogTitle>
        <DialogDescription>
          {remove ? "A remoção desvincula questões de “" + notebook?.name + "”." : notebook
            ? "Escolha questões para “" + notebook.name + "”." : "Escolha as questões e o caderno de destino."}
        </DialogDescription>
      </DialogHeader>

      <fieldset disabled={locked} className="grid min-h-0 min-w-0 content-start overflow-y-auto overscroll-contain md:grid-cols-[15rem_minmax(0,1fr)] md:overflow-hidden">
        <aside className="min-w-0 border-b border-border p-3 md:overflow-y-auto md:overscroll-contain md:border-r md:border-b-0 md:p-4">
          <details className="group" open={!mobile}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-medium">
              <SlidersHorizontal className="size-4 text-primary-text" aria-hidden="true" /> Filtros
            </summary>
            <BatchFilterFields values={filters} facets={facets.data} fixedBank={bank} search={search}
              rangeError={rangeError} disabled={locked}
              onSearch={value => { setSearch(value); setPage(0); setConfirmed(""); }}
              onChange={updateFilters} />
            {facets.isPending && <LoadingBlock kind="filters" label="Carregando filtros…" />}
            {facets.isError && <p role="alert" className="mt-2 text-sm text-destructive">
              Não foi possível carregar as opções.{" "}
              <button type="button" className="underline" onClick={() => void facets.refetch()}>Tentar novamente</button>
            </p>}
          </details>
        </aside>

        <div className="min-w-0 space-y-4 p-3 md:overflow-y-auto md:overscroll-contain md:p-4">
          {!notebook && <div className="grid gap-2">
            {gallery.isPending && <LoadingBlock kind="list" label="Carregando cadernos…" />}
            {gallery.isError && <p role="alert" className="text-sm text-destructive">
              Não foi possível carregar seus cadernos.{" "}
              <button type="button" className="underline" onClick={() => void gallery.refetch()}>Tentar novamente</button>
            </p>}
            <label className="grid gap-1 text-sm">
              Caderno de destino
              <select className="field w-full" value={isNew ? NEW_NOTEBOOK : destination?.id ?? ""}
                onChange={event => { setChoice(event.target.value); setConfirmed(""); setError(""); }}>
                {!destination && <option value="" disabled>Escolha um caderno</option>}
                {gallery.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                <option value={NEW_NOTEBOOK}>Criar novo caderno</option>
              </select>
            </label>
            {isNew && <label className="grid gap-1 text-sm">
              Nome do novo caderno
              <input className="field w-full" maxLength={60} value={name}
                onChange={event => { setName(event.target.value); setError(""); }} />
            </label>}
          </div>}

          <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-medium">Modalidade</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {(Object.keys(modes) as Mode[]).map(value => (
                <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-2 py-1 text-sm has-checked:border-primary">
                  <input type="radio" name={modeGroup} className="shrink-0 accent-primary" checked={mode === value}
                    onChange={() => { setMode(value); changeStrategy(modeSelection[value]); }} />
                  {remove && value === "bulk" ? "Remover em massa" : modes[value]}
                </label>
              ))}
            </div>
          </fieldset>

          {mode === "custom" && <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              Como selecionar
              <select className="field w-full" value={selection.mode}
                onChange={event => changeStrategy(event.target.value as BatchSelection["mode"])}>
                <option value="manual">Marcar questões</option>
                <option value="all">Todos os resultados</option>
                <option value="quantity">Quantidade específica</option>
                <option value="random">Quantidade aleatória</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Prioridade
              <select className="field w-full" value={selection.priority ?? ""}
                onChange={event => {
                  setPage(0);
                  updateSelection({ ...selection, priority: (event.target.value || undefined) as BatchSelection["priority"] });
                }}>
                <option value="">Sem prioridade</option>
                <option value="unanswered">Não respondidas primeiro</option>
                <option value="incorrect">Erradas primeiro</option>
                <option value="both">Não respondidas e erradas primeiro</option>
              </select>
            </label>
            {!canCheck && <label className="grid gap-1 text-sm">
              Quantidade
              <input className="field w-full" type="number" min={1} max={2147483647} inputMode="numeric"
                value={selection.quantity || ""}
                onChange={event => {
                  const quantity = Math.max(0, Math.min(2147483647, Math.trunc(event.target.valueAsNumber || 0)));
                  setPage(0);
                  updateSelection({ ...selection, quantity });
                }} />
            </label>}
            {selection.mode === "random" && <Button type="button" variant="outline" className="min-h-11 self-end"
              onClick={() => { setPage(0); updateSelection({ ...selection, seed: crypto.randomUUID() }); }}>
              Sortear novamente
            </Button>}
          </div>}

          {canCheck && <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="min-h-11"
              disabled={!result?.total || (count === result.total && selection.mode === "all")}
              onClick={() => updateSelection({ ...selection, mode: "all", keys: [] })}>
              Selecionar todos os resultados
            </Button>
            <Button type="button" variant="ghost" className="min-h-11" disabled={!count && !selection.keys.length}
              onClick={() => updateSelection({ ...selection, mode: "manual", keys: [] })}>
              Desmarcar todos
            </Button>
          </div>}

          {preview.isFetching && <p role="status" className="text-sm text-muted-foreground">Atualizando resultados…</p>}
          {preview.isError && <p role="alert" className="text-sm text-destructive">
            {preview.error.message}{" "}
            <button type="button" className="underline" onClick={() => void preview.refetch()}>Tentar novamente</button>
          </p>}
          {result && !result.rows.length && <p className="status-panel text-sm">
            {page > 0 ? "Esta página está vazia." : "Nenhuma questão encontrada."}
          </p>}
          {!!result?.rows.length && <ul className="divide-y divide-border rounded-lg border border-border">
            {result.rows.map(row => {
              const key = batchQuestionKey(row.bank, row.id);
              return <BatchResultRow key={key} row={row} canCheck={canCheck} onToggle={() => {
                const keys = new Set(selectedKeys);
                if (keys.has(key)) keys.delete(key);
                else keys.add(key);
                updateSelection({ ...selection, keys: [...keys] });
              }} />;
            })}
          </ul>}
          {(page > 0 || pages > 1) && <nav aria-label="Páginas dos resultados" className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={page === 0}
              onClick={() => setPage(page - 1)}><ChevronLeft aria-hidden="true" /> Anterior</Button>
            <span className="text-sm">Página {page + 1}{result && " de " + pages}</span>
            <Button type="button" variant="outline" className="min-h-11" disabled={page + 1 >= pages || preview.isFetching}
              onClick={() => setPage(page + 1)}>Próxima <ChevronRight aria-hidden="true" /></Button>
          </nav>}
        </div>
      </fieldset>

      <footer className="space-y-2 border-t border-border bg-card px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs tabular-nums sm:grid-cols-4 sm:text-sm" aria-live="polite">
          <span>Encontradas <strong>{result ? format(result.total) : "–"}</strong></span>
          <span>Selecionadas <strong>{result ? format(count) : "–"}</strong></span>
          <span>Já no caderno <strong>{result ? format(result.existing) : "–"}</strong></span>
          <span>{remove ? "A remover" : "Novas"} <strong>{result ? format(affected) : "–"}</strong></span>
        </div>
        <BatchFilterSummary filters={appliedFilters} />
        {needsConfirmation && !retry && <div className="flex min-h-9 items-center gap-2 text-sm">
          <Checkbox id={confirmationId} checked={confirmationChecked} disabled={busy}
            onCheckedChange={checked => setConfirmed(checked === true ? confirmationKey : "")} />
          <label htmlFor={confirmationId} className="cursor-pointer">
            {remove ? "Confirmo a remoção das questões selecionadas do caderno."
              : "Confirmo a adição de questões de todo o banco sem filtros."}
          </label>
        </div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={close}>Cancelar</Button>
          <Button type="button" variant={remove ? "destructive" : "default"} className="min-h-11 flex-1 sm:flex-none"
            disabled={busy || (!retry && (preview.isFetching || !!preview.error || affected === 0
              || (isNew && !name.trim()) || (needsConfirmation && !confirmationChecked)))}
            onClick={() => void submit()}>
            {busy && <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />}
            {busy ? (remove ? "Removendo…" : "Adicionando…") : retry ? "Tentar novamente" : action + " " + questionLabel(affected)}
          </Button>
          {busy && <span role="status" className="sr-only">Aguarde a conclusão da operação.</span>}
        </div>
      </footer>
    </DialogContent>
  );
}

function BatchResultRow({ row, canCheck, onToggle }: { row: BatchRow; canCheck: boolean; onToggle: () => void }) {
  const id = useId();
  const meta = [notebookBankLabels[row.bank], row.area, row.subject, row.institution, row.year, progress[row.progress]]
    .filter(Boolean).join(" · ");
  return <li className="flex min-w-0 items-start gap-3 p-2.5">
    <Checkbox id={id} className="mt-1" checked={row.selected} disabled={!canCheck} onCheckedChange={onToggle} />
    <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer break-words">
      <span className="line-clamp-2 text-sm font-medium">{row.excerpt || row.subject || "Questão"}</span>
      <span className="mt-1 block text-xs text-muted-foreground">{meta}{row.existing && " · Já no caderno"}</span>
    </label>
  </li>;
}

const facetsConfig = [
  ["areas", "Área"], ["subjects", "Assunto"], ["institutions", "Instituição"], ["years", "Ano"],
  ["difficulties", "Dificuldade"], ["tags", "Tags"], ["statuses", "Desempenho"],
  ["types", "Tipo de questão"], ["sources", "Origem · arquivo"],
] as const;
const facetLabels = {
  statuses: notebookProgressLabels as Record<string, string>,
  types: notebookQuestionTypes,
};

function BatchFilterFields({
  values, facets, fixedBank, search, rangeError, disabled, onSearch, onChange,
}: {
  values: BatchFilters; facets: BatchFacets | undefined; fixedBank: NotebookBank | undefined; search: string;
  rangeError: boolean; disabled: boolean; onSearch: (value: string) => void; onChange: (values: BatchFilters) => void;
}) {
  const subjectsFor = (areas: string[]) => facets?.subjects
    .filter(entry => !areas.length || areas.includes(entry.area)).map(entry => entry.subject) ?? [];
  const subjects = subjectsFor(values.areas ?? []);
  const showPrivate = !values.banks?.length || values.banks.includes("private");

  return (
    <div className="grid grid-cols-2 gap-2 pt-1 md:grid-cols-1">
      <label className="col-span-full grid gap-1 text-sm">
        Buscar enunciado
        <input type="search" className="field w-full" value={search} onChange={event => onSearch(event.target.value)} />
      </label>
      {!fixedBank && <FacetPicker label="Origem · banco" selected={(values.banks ?? []).map(key => notebookBankLabels[key])}
        options={Object.values(notebookBankLabels)} disabled={disabled}
        onChange={label => {
          const key: NotebookBank = label === notebookBankLabels.public ? "public" : "private";
          const current = values.banks ?? [];
          const banks = current.includes(key) ? current.filter(item => item !== key) : [...current, key];
          onChange({
            ...values, banks, areas: [], subjects: [],
            ...(banks.length === 1 && banks[0] === "public" ? { difficulties: [], sources: [] } : {}),
          });
        }}
        onClear={() => onChange({ ...values, banks: [] })} />}
      {facetsConfig.map(([key, title]) => {
        if (!showPrivate && (key === "sources" || key === "difficulties")) return null;
        const labels = key === "statuses" || key === "types" ? facetLabels[key] : undefined;
        const options = key === "statuses" || key === "types" ? Object.keys(facetLabels[key])
          : key === "subjects" ? subjects : facets?.[key] ?? [];
        const selectedValues = (key === "tags" ? values.requiredTags ?? values.tags : values[key]) ?? [];
        const toLabel = (value: string) => labels?.[value] ?? value;
        function setSelected(selected: string[]) {
          onChange({
            ...values, [key]: selected,
            ...(key === "areas" ? { subjects: (values.subjects ?? []).filter(subject => subjectsFor(selected).includes(subject)) } : {}),
            ...(key === "tags" ? { requiredTags: undefined } : {}),
            ...(key === "statuses" ? { reviewGoal: undefined } : {}),
          });
        }
        return <FacetPicker key={key} label={title} selected={selectedValues.map(toLabel)}
          options={options.map(toLabel)} disabled={disabled || (!options.length && !selectedValues.length)}
          onChange={label => {
            const value = [...selectedValues, ...options].find(item => toLabel(item) === label) ?? label;
            setSelected(selectedValues.includes(value) ? selectedValues.filter(item => item !== value) : [...selectedValues, value]);
          }}
          onClear={() => setSelected([])} />;
      })}
      <div className="col-span-full grid grid-cols-2 gap-2">
        {([["yearFrom", "Ano inicial"], ["yearTo", "Ano final"]] as const).map(([key, title]) =>
          <label key={key} className="grid min-w-0 gap-1 text-sm">{title}
            <input className="field w-full" type="number" inputMode="numeric" min={1} max={9999}
              aria-invalid={rangeError} value={values[key] ?? ""}
              onChange={event => {
                const year = event.target.valueAsNumber;
                onChange({ ...values, [key]: year >= 1 && year <= 9999 ? Math.trunc(year) : undefined });
              }} />
          </label>)}
      </div>
      {rangeError && <p role="alert" className="col-span-full text-sm text-destructive">O ano inicial deve ser menor ou igual ao final.</p>}
      {([["images", "Imagens"], ["comments", "Comentários"]] as const).map(([key, title]) =>
        <label key={key} className="grid min-w-0 gap-1 text-sm">{title}
          <select className="field w-full" value={values[key] === undefined ? "" : String(values[key])}
            onChange={event => onChange({ ...values, [key]: event.target.value ? event.target.value === "true" : undefined })}>
            <option value="">Qualquer</option>
            <option value="true">Com {title.toLowerCase()}</option>
            <option value="false">Sem {title.toLowerCase()}</option>
          </select>
        </label>)}
      <Button type="button" variant="ghost" className="col-span-full min-h-11"
        onClick={() => { onSearch(""); onChange(fixedBank ? { banks: [fixedBank] } : {}); }}>
        Limpar filtros
      </Button>
    </div>
  );
}

function BatchFilterSummary({ filters }: { filters: BatchFilters }) {
  const summary = [
    filters.banks?.map(bank => notebookBankLabels[bank]).join(", "),
    ...facetsConfig.map(([key, label]) => {
      const values = key === "tags" ? filters.requiredTags ?? filters.tags : filters[key];
      const labels = key === "statuses" || key === "types" ? facetLabels[key] : undefined;
      return values?.length ? label + " · " + values.map(value => labels?.[value] ?? value).join(", ") : null;
    }),
    filters.yearFrom && "A partir de " + filters.yearFrom,
    filters.yearTo && "Até " + filters.yearTo,
    filters.images !== undefined && (filters.images ? "Com imagens" : "Sem imagens"),
    filters.comments !== undefined && (filters.comments ? "Com comentários" : "Sem comentários"),
    filters.search && "Busca por “" + filters.search + "”",
    filters.origem && "Caderno / edição — " + filters.origem,
    filters.modalidade?.length && "Modalidade — " + filters.modalidade.join(", "),
    filters.questionId && "Questão específica",
    filters.reviewGoal !== undefined && "Revisão de erros",
  ].filter(Boolean);
  const text = summary.join(" • ") || "Nenhum filtro aplicado.";
  return (
    <details className="group text-xs text-muted-foreground">
      <summary className="cursor-pointer truncate">
        Resumo dos filtros <span className="group-open:hidden">· {text}</span>
      </summary>
      <p className="mt-1 max-h-16 overflow-y-auto break-words">{text}</p>
    </details>
  );
}
