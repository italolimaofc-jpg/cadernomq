import { prepareExam } from "@/lib/exam-filters";
import { ConfirmAction } from "@/components/ConfirmAction";
import { useIsMobile } from "@/hooks/use-mobile";
import { isNativeShell } from "@/lib/platform";
import { useStudyMode } from "@/hooks/use-study-mode";
import { BankFilters, BankListControls } from "@/components/BankFilters";
import { canShowFilteredQuestionNav, FilteredQuestionNav, useBankQuestionNavigation } from "@/components/FilteredQuestionNav";
import { PrivateBankStatus } from "@/components/PrivateBankStatus";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { SwipeList } from "@/components/SwipeList";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { extractQuestions } from "@/lib/extract.functions";
import { AiSettings } from "@/components/ByokDialog";
import { useAiSettings } from "@/lib/use-ai-settings";
import type { ExtractedQuestion } from "@/lib/extract.functions";
import { uploadImage } from "@/lib/images";
import { downloadJson, downloadTaxonomy } from "@/lib/export";
import {
  filterQuestions,
  sortQuestions,
  SORTS,
  STATUSES,
  type Sort,
  type Status,
} from "@/lib/filters";
import { EditQuestionDialog } from "@/components/EditQuestionDialog";
import { BulkBar } from "@/components/BulkBar";
import type { Question } from "@/lib/store";
import { QTYPES, useSession, useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { DuplicateCleaner } from "@/components/DuplicateCleaner";
import { QuestionCard } from "@/components/QuestionCard";
import { SaveQuestionToNotebook } from "@/components/SaveQuestionToNotebook";
import { NotebookBatchDialog } from "@/components/NotebookBatchDialog";
import { privateNotebookFilters } from "@/lib/notebook-batch";
import { FacetPicker } from "@/components/FacetPicker";
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Download,
  FileUp,
  Plus,
  Shuffle,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { orderByIds, shuffle } from "@/lib/shuffle";
import { visibleQuestionGroups } from "@/lib/private-bank-window";

const QUESTIONS_PER_BATCH = 25;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Caderno — A experiência de estudo perfeita para você" },
      {
        name: "description",
        content:
          "Questões, resumos, flashcards e planejamento em um só lugar, para estudar do seu jeito.",
      },
      { property: "og:title", content: "Caderno" },
      { property: "og:description", content: "A experiência de estudo perfeita para você." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  // O shell Android antigo continua abrindo diretamente no seu banco.
  return isNativeShell ? (
    <MeuBanco />
  ) : (
    <p className="py-16 text-center text-muted-foreground" role="status">
      Abrindo Painel…
    </p>
  );
}

export function MeuBanco() {
  const userId = useSession().session?.user.id;
  const {
    bankStatus,
    questions,
    attempts,
    notes,
    setNote,
    highlights,
    setHighlights,
    tags,
    setTags,
    addQuestions,
    deleteReviewedDuplicate,
    answer,
    clearAll,
  } = useStore();
  const [withImages, setWithImages] = useState(true);
  const [editing, setEditing] = useState<Question | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string, v: boolean) =>
    setSel((p) => {
      const n = new Set(p);
      if (v) n.add(id);
      else n.delete(id);
      return n;
    });
  const extract = useServerFn(extractQuestions);
  const ai = useAiSettings();
  const [picked, setPicked] = useState<string[]>([]);
  const [area, setArea] = useState("Todos");
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const mobile = useIsMobile() && !isNativeShell;
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const areaInput = useRef<HTMLSelectElement>(null);

  const areas = useMemo(() => [...new Set(questions.map((q) => q.area))].sort(), [questions]);
  const byArea = area === "Todos" ? questions : questions.filter((q) => q.area === area);
  const subjects = useMemo(() => [...new Set(byArea.map((q) => q.subject))].sort(), [byArea]);
  const [types, setTypes] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>("Todas");
  const [sort, setSort] = useState<Sort>("padrao");
  const [randomOrder, setRandomOrder] = useState<{ key: string; ids: string[] } | null>(null);
  const [shuffleRound, setShuffleRound] = useState(0);
  const filtersKey = JSON.stringify([area, types, picked, status]);
  const shuffledIds = randomOrder?.key === filtersKey ? randomOrder.ids : null;
  const baseSorted = useMemo(
    () =>
      sortQuestions(
        filterQuestions(questions, attempts, { area, types, subjects: picked, status }),
        attempts,
        sort,
      ),
    [questions, attempts, area, types, picked, status, sort],
  );
  const list = useMemo(
    () => (shuffledIds ? orderByIds(baseSorted, shuffledIds) : baseSorted),
    [baseSorted, shuffledIds],
  );
  const [groupBy, setGroupBy] = useState<"nenhum" | "area" | "assunto" | "pdf" | "etiqueta">(
    "area",
  );
  const handleShuffle = () => {
    setRandomOrder({ key: filtersKey, ids: shuffle(baseSorted.map((q) => q.id)) });
    setGroupBy("nenhum");
    setShuffleRound((r) => r + 1);
  };
  const mode = useStudyMode(JSON.stringify([userId, filtersKey, sort, shuffleRound]), list.length);
  const groups = useMemo(() => {
    if (mode.exam || mode.single || groupBy === "nenhum")
      return [["Todas", list]] as [string, typeof list][];
    const m = new Map<string, typeof list>();
    list.forEach((q) => {
      const keys =
        groupBy === "pdf"
          ? [q.source]
          : groupBy === "etiqueta"
            ? tags[q.id]?.length
              ? (tags[q.id] ?? [])
              : ["Sem etiqueta"]
            : groupBy === "area"
              ? [q.area]
              : [q.subject];
      for (const k of keys) {
        const group = m.get(k);
        if (group) group.push(q);
        else m.set(k, [q]);
      }
    });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [list, groupBy, tags, mode.exam, mode.single]);
  const viewKey = JSON.stringify([filtersKey, sort, shuffleRound, groupBy]);
  const questionNav = useBankQuestionNavigation<HTMLDivElement>(
    JSON.stringify([userId, viewKey]),
    bankStatus === "ready",
  );
  const showFilteredNavigation = !isNativeShell && canShowFilteredQuestionNav(list.length, bankStatus === "ready");
  const entries = useMemo(
    () => (showFilteredNavigation ? list.map(({ id }) => ({ id, correct: attempts[id]?.correct })) : []),
    [showFilteredNavigation, list, attempts],
  );
  const questionNumbers = useMemo(
    () => new Map(isNativeShell ? [] : list.map(({ id }, index) => [id, index + 1] as const)),
    [list],
  );
  const [visibleWindow, setVisibleWindow] = useState({
    key: viewKey,
    start: 0,
    limit: QUESTIONS_PER_BATCH,
  });
  const groupSize = useMemo(
    () => groups.reduce((size, [, items]) => size + items.length, 0),
    [groups],
  );
  const sameWindow = visibleWindow.key === viewKey && visibleWindow.start < groupSize;
  const visibleStart = sameWindow ? visibleWindow.start : 0;
  const visibleLimit = sameWindow ? visibleWindow.limit : QUESTIONS_PER_BATCH;
  const {
    groups: shownGroups,
    total: groupedTotal,
    visible: shownTotal,
  } = useMemo(
    () => visibleQuestionGroups(groups, visibleLimit, visibleStart),
    [groups, visibleLimit, visibleStart],
  );
  const showMore = () => {
    if (visibleLimit < groupedTotal)
      setVisibleWindow({
        key: viewKey,
        start: visibleStart,
        limit: visibleLimit + QUESTIONS_PER_BATCH,
      });
  };
  const pickQuestion = (id: string) => {
    if (mode.single) mode.pick((questionNumbers.get(id) ?? 1) - 1);
    if (!shownGroups.some(({ shown }) => shown.some((question) => question.id === id))) {
      let offset = 0;
      for (const [, items] of groups) {
        const index = items.findIndex((question) => question.id === id);
        if (index !== -1) {
          const start = Math.floor((offset + index) / QUESTIONS_PER_BATCH) * QUESTIONS_PER_BATCH;
          setVisibleWindow({ key: viewKey, start, limit: start + QUESTIONS_PER_BATCH });
          break;
        }
        offset += items.length;
      }
    }
    questionNav.jump(id);
  };
  const answered = questions.filter((q) => attempts[q.id]).length;
  const right = questions.filter((q) => attempts[q.id]?.correct).length;

  const filterCount =
    Number(area !== "Todos") + picked.length + types.length + Number(status !== "Todas");
  function changeArea(next: string) {
    setArea(next);
    setPicked((current) =>
      current.filter((subject) =>
        questions.some((q) => (next === "Todos" || q.area === next) && q.subject === subject),
      ),
    );
  }
  function toggleSubject(subject: string) {
    setPicked((current) =>
      current.includes(subject)
        ? current.filter((value) => value !== subject)
        : [...current, subject],
    );
  }
  function clearFilters() {
    if (!isNativeShell) (filterTrigger.current ?? areaInput.current)?.focus();
    changeArea("Todos");
    setPicked([]);
    setTypes([]);
    setStatus("Todas");
  }

  async function onFile(file: File) {
    try {
      setBusy("Lendo o PDF…");
      setProgress(0);
      const { questionPdfBatches } = await import("@/lib/pdf-batches");
      const batches = await questionPdfBatches(file, ai.byok?.provider, (p) => setProgress(p * 25));
      const qs: ExtractedQuestion[] = [];
      for (const [i, batch] of batches.entries()) {
        setBusy(`Identificando questões · lote ${i + 1} de ${batches.length}…`);
        const timer = setInterval(
          () => setProgress((p) => p + (25 + (70 * (i + 1)) / batches.length - p) * 0.04),
          500,
        );
        try {
          qs.push(...(await extract({ data: { ...batch, byok: ai.byok } })));
        } finally {
          clearInterval(timer);
        }
      }
      setProgress(100);
      if (!qs.length) throw new Error("Nenhuma questão encontrada no PDF.");
      if (
        !window.confirm(
          "Importar " +
            qs.length +
            " questões para Meu Banco? Duplicatas serão ignoradas. Imagens pendentes: " +
            qs.filter((q) => q.hasImage).length +
            "\n\nPrévia: " +
            qs
              .slice(0, 3)
              .map((q) => q.statement.slice(0, 120))
              .join("\n"),
        )
      )
        return;
      const pageUrls = new Map<number, string>();
      if (withImages) {
        const pages = [...new Set(qs.flatMap((q) => (q.hasImage && q.page ? [q.page] : [])))];
        if (pages.length) {
          setBusy("Salvando as imagens das páginas…");
          const { renderPages } = await import("@/lib/pdf");
          const blobs = await renderPages(file, pages);
          for (const [n, b] of blobs) pageUrls.set(n, await uploadImage(b));
        }
      }
      const r = await addQuestions(
        qs.map(({ page, hasImage, ...q }) => {
          const image = page ? pageUrls.get(page) : null;
          return { ...q, images: hasImage && image ? [image] : [] };
        }),
        file.name,
      );
      toast.success(
        `${r.added} questões adicionadas${r.skipped ? `; ${r.skipped} repetidas ignoradas` : ""}`,
      );
    } catch (e) {
      ai.reportError(e);
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  if (bankStatus !== "ready") {
    return (
      <PrivateBankStatus status={bankStatus} className="py-16 text-center text-muted-foreground" />
    );
  }

  const compact = mobile && questions.length > 0;
  const actions = (
    <div className={isNativeShell ? "contents" : "flex flex-wrap gap-2"}>
      <button
        type="button"
        className="web-only study-back-link min-h-11"
        disabled={!!busy}
        onClick={() => {
          const tools = input.current?.closest("details");
          if (tools) tools.open = true;
          if (ai.canUse) input.current?.click();
          else tools?.querySelector("summary")?.focus();
        }}
      >
        Importar PDF
      </button>
      <Button asChild variant="outline" className="min-h-11">
        <Link to="/adicionar">
          <Plus aria-hidden="true" /> Adicionar questão
        </Link>
      </Button>
    </div>
  );

  const listActions = (
    <>
      {userId && (
        <NotebookBatchDialog
          key={userId}
          userId={userId}
          bank="private"
          compactTrigger={!isNativeShell}
          initialFilters={privateNotebookFilters(area, picked, types, status)}
        />
      )}
      <Button
        variant="outline"
        type="button"
        disabled={!list.length}
        onClick={() => setSel(new Set(list.map((q) => q.id)))}
      >
        Selecionar todas as filtradas ({list.length})
      </Button>
      {list.length > 0 && (
        <Button
          variant="ghost"
          type="button"
          onClick={() => downloadJson(list, tags, "questoes-filtradas.json")}
        >
          Exportar filtradas
        </Button>
      )}
      <Button variant="ghost" type="button" onClick={() => downloadTaxonomy(questions)}>
        Exportar assuntos/áreas
      </Button>
    </>
  );
  const studyControls = mode.controls((i) => {
    const q = list[i];
    if (q) pickQuestion(q.id);
  });
  const simulate = (
    <Link
      className={isNativeShell ? "quiet-action" : "public-bank-sim quiet-action"}
      title="Criar simulado com área e assuntos"
      to="/simulado"
      onClick={() =>
        prepareExam(userId, {
          source: "privado",
          areas: area === "Todos" ? [] : [area],
          subjects: picked,
          institutions: [],
          years: [],
          tags: [],
          unanswered: false,
        })
      }
    >
      {isNativeShell ? "Criar simulado com área e assuntos" : "Criar simulado"}
    </Link>
  );

  return (
    <div className="mx-auto min-w-0 bank-page max-w-4xl space-y-5 sm:space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="study-title">Meu Banco</h1>
          <p className="mt-2 text-sm tabular-nums text-muted-foreground">
            {questions.length.toLocaleString("pt-BR")} questões · {answered} respondidas · {right}{" "}
            acertos
          </p>
        </div>
        {!compact && actions}
      </header>
      <details
        id="pdf"
        open={(typeof window !== "undefined" && window.location.hash === "#pdf") || undefined}
        className={
          isNativeShell ? "group min-w-0 border-b border-border pb-2" : "public-admin-tools"
        }
      >
        {isNativeShell ? (
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-sm text-sm font-medium [&::-webkit-details-marker]:hidden">
            Importar e gerenciar questões{" "}
            <ChevronDown className="size-4 group-open:rotate-180" aria-hidden="true" />
          </summary>
        ) : (
          <summary className="public-admin-summary">
            <span className="public-admin-accent-icon">
              <SlidersHorizontal aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-2xl font-semibold">Gerenciar Meu Banco</span>
              <span className="mt-1 block text-sm text-muted-foreground">
                Importe, organize e mantenha suas questões atualizadas.
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="public-admin-collapse size-4" />
          </summary>
        )}
        <div
          className={
            isNativeShell
              ? "grid min-w-0 gap-3 border-t border-border py-3 sm:justify-items-start"
              : "public-admin-content"
          }
        >
          {compact && actions}
          {!isNativeShell && questions.length > 0 && !busy && (
            <>
              <p className="public-admin-section-label">Ações rápidas</p>
              <div className="public-admin-quick">
                <button
                  type="button"
                  className="public-admin-action"
                  onClick={() => downloadJson(questions, tags)}
                >
                  <span className="public-admin-action-icon">
                    <Download aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 text-start">
                    <span className="block font-semibold">Exportar banco (JSON)</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Baixar uma cópia das suas questões.
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" className="public-admin-action-chevron" />
                </button>
                <DuplicateCleaner
                  presentation="admin"
                  questions={questions.map((q) => ({ ...q, tags: tags[q.id] }))}
                  keepScore={(q) =>
                    (attempts[q.id] ? 2 : 0) +
                    (notes[q.id] || tags[q.id]?.length || highlights[q.id]?.length ? 1 : 0)
                  }
                  remove={deleteReviewedDuplicate}
                />
              </div>
            </>
          )}
          {!isNativeShell && <p className="public-admin-section-label">Importação em lote</p>}
          <div className={isNativeShell ? "contents" : "public-admin-import space-y-3"}>
            {!isNativeShell && (
              <div className="public-admin-import-header">
                <span className="public-admin-accent-icon">
                  <FileUp aria-hidden="true" />
                </span>
                <div className="public-admin-import-copy flex-1">
                  <h3 className="font-semibold">Importar questões por PDF</h3>
                  <p className="text-xs text-muted-foreground">
                    Extraia questões com ou sem imagens para seu banco privado.
                  </p>
                </div>
              </div>
            )}
            <input
              ref={input}
              type="file"
              accept="application/pdf"
              hidden
              onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
            />
            <button
              type="button"
              className={isNativeShell ? "btn-primary justify-self-start" : "public-admin-upload"}
              disabled={!!busy || !ai.canUse}
              onClick={() => input.current?.click()}
            >
              {!isNativeShell && <FileUp aria-hidden="true" className="size-4" />}
              {busy ? "Processando…" : "Enviar PDF"}
            </button>
            <AiSettings settings={ai} />
            <div
              className="flex flex-wrap gap-2 text-sm"
              role="group"
              aria-label="Conteúdo extraído do PDF"
            >
              <button
                type="button"
                aria-pressed={!withImages}
                className={cn("chip min-h-11", !withImages && "chip-active")}
                onClick={() => setWithImages(false)}
              >
                Só texto
              </button>
              <button
                type="button"
                aria-pressed={withImages}
                className={cn("chip min-h-11", withImages && "chip-active")}
                onClick={() => setWithImages(true)}
              >
                Com imagens
              </button>
            </div>
            {busy && (
              <div
                className="progress-track"
                role="progressbar"
                aria-label="Extração de questões do PDF"
                aria-valuenow={Math.round(progress)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="progress-fill" style={{ width: `${progress}%` }} />
              </div>
            )}
            {busy && (
              <p role="status" className="text-sm text-muted-foreground">
                {Math.round(progress)}% · {busy}
              </p>
            )}
          </div>
          {isNativeShell && questions.length > 0 && !busy && (
            <button
              type="button"
              className="quiet-action ps-0 underline underline-offset-4"
              onClick={() => downloadJson(questions, tags)}
            >
              Exportar banco (JSON)
            </button>
          )}
          {isNativeShell && questions.length > 0 && !busy && (
            <DuplicateCleaner
              questions={questions.map((q) => ({ ...q, tags: tags[q.id] }))}
              keepScore={(q) =>
                (attempts[q.id] ? 2 : 0) +
                (notes[q.id] || tags[q.id]?.length || highlights[q.id]?.length ? 1 : 0)
              }
              remove={deleteReviewedDuplicate}
            />
          )}
          {questions.length > 0 && !busy && (
            <div className={isNativeShell ? "contents" : "public-admin-sensitive"}>
              {!isNativeShell && (
                <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <AlertTriangle aria-hidden="true" className="size-4 shrink-0" /> Ação irreversível
                </span>
              )}
              <ConfirmAction
                presentation={isNativeShell ? "default" : "admin-delete"}
                label="Apagar tudo"
                scope={
                  "Excluir todas as " +
                  questions.length +
                  " questões do Meu Banco, inclusive as que estão fora dos filtros, e o progresso associado."
                }
                action={clearAll}
              />
            </div>
          )}
        </div>
      </details>

      {questions.length > 0 ? (
        <>
          <div className={isNativeShell ? "contents" : "bank-layout"}>
            <div className={isNativeShell ? "contents" : "bank-sidebar"}>
              <section
                aria-label="Filtrar questões"
                className="bank-filter-panel grid min-w-0 gap-3 rounded-xl border border-border bg-card p-3 sm:p-4"
              >
                <h2 className="font-display text-lg font-semibold leading-tight">Filtros</h2>
                <BankFilters
                  total={list.length}
                  triggerRef={filterTrigger}
                  count={filterCount}
                  primary={
                    <div className="grid min-w-0 grid-cols-2 items-end gap-2 sm:max-w-xl sm:gap-3">
                      <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
                        Área
                        <select
                          ref={areaInput}
                          className="field text-sm"
                          value={area}
                          onChange={(event) => changeArea(event.target.value)}
                        >
                          <option value="Todos">Todas as áreas</option>
                          {areas
                            .filter((value) => value !== "Todos")
                            .map((value) => (
                              <option key={value}>{value}</option>
                            ))}
                        </select>
                      </label>
                      <FacetPicker
                        label="Assunto"
                        selected={picked}
                        options={subjects}
                        onChange={toggleSubject}
                        onClear={() => setPicked([])}
                      />
                    </div>
                  }
                  applied={
                    filterCount > 0 && (
                      <div
                        className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
                        onClick={(event) => {
                          if ((event.target as Element).closest("button"))
                            filterTrigger.current?.focus();
                        }}
                      >
                        {area !== "Todos" && (
                          <button
                            className="web-only chip chip-active min-h-11"
                            aria-label={`Remover área ${area}`}
                            onClick={() => changeArea("Todos")}
                          >
                            {area} ×
                          </button>
                        )}
                        {types.map((type) => (
                          <button
                            key={type}
                            className="web-only chip chip-active min-h-11"
                            aria-label={`Remover tipo ${type}`}
                            onClick={() => setTypes((current) => current.filter((t) => t !== type))}
                          >
                            {type} ×
                          </button>
                        ))}
                        {status !== "Todas" && (
                          <button
                            className="web-only chip chip-active min-h-11"
                            aria-label={`Remover situação ${status}`}
                            onClick={() => setStatus("Todas")}
                          >
                            {status} ×
                          </button>
                        )}
                        {picked.map((subject) => (
                          <button
                            type="button"
                            key={subject}
                            className="chip chip-active inline-flex min-h-11 max-w-full items-center gap-2 text-start"
                            aria-label={`Remover assunto: ${subject}`}
                            onClick={() => toggleSubject(subject)}
                          >
                            {subject} <X className="size-4 shrink-0" aria-hidden="true" />
                          </button>
                        ))}
                        <button
                          type="button"
                          className="quiet-action border border-transparent px-2.5 hover:border-border"
                          onClick={clearFilters}
                        >
                          Limpar filtros
                        </button>
                      </div>
                    )
                  }
                  trigger={
                    <>
                      <SlidersHorizontal
                        className="size-4 text-muted-foreground"
                        aria-hidden="true"
                      />{" "}
                      Mais filtros
                      {types.length + Number(status !== "Todas") > 0 &&
                        ` (${types.length + Number(status !== "Todas")})`}
                      <ChevronDown className="size-4 group-open:rotate-180" aria-hidden="true" />
                    </>
                  }
                >
                  <div className="mt-3 grid min-w-0 grid-cols-2 items-end gap-2 border-t border-border pt-3 sm:max-w-xl sm:gap-3">
                    <FacetPicker
                      label="Tipo"
                      options={QTYPES}
                      selected={types}
                      onChange={(type) =>
                        setTypes((current) =>
                          current.includes(type)
                            ? current.filter((value) => value !== type)
                            : [...current, type],
                        )
                      }
                      onClear={() => setTypes([])}
                    />
                    <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
                      Situação da resposta
                      <select
                        className="field text-sm"
                        value={status}
                        onChange={(e) => setStatus(e.target.value as Status)}
                      >
                        {STATUSES.map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </BankFilters>
              </section>
              {showFilteredNavigation && (
                <FilteredQuestionNav
                  entries={entries}
                  current={questionNav.current}
                  pending={questionNav.pending}
                  onPick={pickQuestion}
                />
              )}
            </div>
            <div
              ref={questionNav.resultsRef}
              className={isNativeShell ? "contents" : "bank-results min-w-0 space-y-5"}
            >
              {isNativeShell && !mode.single && simulate}
              {(mode.single || isNativeShell) && studyControls}
              {!mode.single && (
                <BankListControls
                  studyControls={studyControls}
                  simulation={simulate}
                  heading={
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 sm:block">
                      <h2 className="study-section-title">Questões</h2>
                      <p role="status" className="text-sm text-muted-foreground">
                        {list.length} {list.length === 1 ? "resultado" : "resultados"}
                      </p>
                    </div>
                  }
                  order={
                    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 sm:w-auto">
                      <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
                        Ordenar
                        <select
                          className="field max-w-44 text-sm"
                          value={shuffledIds ? "random" : sort}
                          onChange={(event) => {
                            if (event.target.value === "random") handleShuffle();
                            else {
                              setRandomOrder(null);
                              setSort(event.target.value as Sort);
                              setShuffleRound((round) => round + 1);
                            }
                          }}
                        >
                          {Object.entries(SORTS).map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                          ))}
                          <option value="random">Aleatória</option>
                        </select>
                      </label>
                      <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
                        Agrupar
                        <select
                          className="field max-w-40 text-sm"
                          value={groupBy}
                          onChange={(event) => setGroupBy(event.target.value as typeof groupBy)}
                        >
                          <option value="nenhum">Sem grupos</option>
                          <option value="area">Por área</option>
                          <option value="assunto">Por assunto</option>
                          <option value="pdf">Por PDF</option>
                          <option value="etiqueta">Por etiqueta</option>
                        </select>
                      </label>
                      <Button
                        variant="ghost"
                        className="size-11 px-0 sm:w-auto sm:px-3"
                        onClick={handleShuffle}
                        disabled={list.length < 2}
                        aria-label="Embaralhar questões"
                        title="Embaralhar questões"
                      >
                        <Shuffle aria-hidden="true" />
                        <span className="hidden sm:inline">Embaralhar</span>
                      </Button>
                    </div>
                  }
                >
                  {isNativeShell ? (
                    <details className="group border-b border-border pb-2">
                      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-sm text-sm font-medium [&::-webkit-details-marker]:hidden">
                        Seleção e exportação{" "}
                        <ChevronDown className="size-4 group-open:rotate-180" aria-hidden="true" />
                      </summary>
                      <div className="flex min-w-0 flex-wrap gap-2 pt-2">{listActions}</div>
                    </details>
                  ) : (
                    listActions
                  )}
                </BankListControls>
              )}
              {!mode.single && sel.size > 0 && (
                <BulkBar ids={[...sel]} onDone={() => setSel(new Set())} />
              )}
              {editing && <EditQuestionDialog q={editing} onClose={() => setEditing(null)} />}
              <div className="mx-auto max-w-3xl space-y-6">
                {visibleStart > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      setVisibleWindow({
                        key: viewKey,
                        start: Math.max(0, visibleStart - QUESTIONS_PER_BATCH),
                        limit: visibleLimit,
                      })
                    }
                  >
                    Mostrar questões anteriores
                  </Button>
                )}
                {!list.length && (
                  <p className="status-panel">Nenhuma questão encontrada com estes filtros.</p>
                )}
                {(mode.single
                  ? [
                      {
                        name: "Atual",
                        all: list,
                        shown: list.slice(mode.position, mode.position + 1),
                      },
                    ]
                  : shownGroups
                ).map(({ name, all: qs, shown }, groupIndex) => {
                  const groupId = `private-bank-group-${groupIndex}`;
                  const atBatchEnd =
                    groupIndex === shownGroups.length - 1 && visibleLimit < groupedTotal;
                  const advanceBatch = atBatchEnd
                    ? () => {
                        showMore();
                        if (shown.length === qs.length)
                          requestAnimationFrame(() => {
                            document
                              .getElementById(`private-bank-group-${groupIndex + 1}`)
                              ?.scrollIntoView({ block: "start" });
                          });
                      }
                    : undefined;
                  const questionList = (
                    <SwipeList
                      className="space-y-5"
                      onLoadMore={advanceBatch}
                      grandTotal={qs.length}
                      resetKey={`${filtersKey}-${sort}-${shuffleRound}-${groupBy}`}
                    >
                      {shown.map((q, i) => (
                        <QuestionCard
                          key={q.id}
                          q={q}
                          index={questionNumbers.get(q.id) ?? i + 1}
                          {...(!isNativeShell && {
                            bankNavigation: true,
                            onPendingEvaluation: questionNav.setPendingEvaluation,
                          })}
                          notebookAction={
                            <SaveQuestionToNotebook bank="private" questionId={q.id} />
                          }
                          attempt={attempts[q.id]}
                          onAnswer={(l, ms, resp) => answer(q, l, ms, resp)}
                          note={notes[q.id]}
                          onNote={(t) => setNote(q.id, t)}
                          tags={tags[q.id] ?? []}
                          onTags={(t) => setTags(q.id, t)}
                          selected={sel.has(q.id)}
                          {...(!mode.single && { onSelect: (v: boolean) => toggle(q.id, v) })}
                          onEdit={() => setEditing(q)}
                          highlights={highlights[q.id] ?? []}
                          onHighlights={(h) => setHighlights(q.id, h)}
                        />
                      ))}
                    </SwipeList>
                  );
                  return mode.single || mode.exam || groupBy === "nenhum" ? (
                    <div key={name} id={groupId}>
                      {questionList}
                    </div>
                  ) : (
                    <div key={name} id={groupId} className="relative scroll-mt-24">
                      <label className="absolute start-0 top-0 grid size-11 cursor-pointer place-items-center">
                        <GroupCheck
                          ids={qs.map((q) => q.id)}
                          sel={sel}
                          onChange={(ids, checked) =>
                            setSel((previous) => {
                              const next = new Set(previous);
                              ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
                              return next;
                            })
                          }
                        />
                      </label>
                      <details open className="group-section space-y-3">
                        <summary className="group-summary min-h-11 ps-12">
                          <span className="font-display text-xl">
                            {groupBy === "etiqueta" && name !== "Sem etiqueta" ? `#${name}` : name}
                          </span>
                          <span className="text-sm text-muted-foreground">
                            {qs.length} {qs.length === 1 ? "questão" : "questões"} ·{" "}
                            {qs.filter((q) => attempts[q.id]?.correct).length} acertos
                          </span>
                        </summary>
                        {questionList}
                      </details>
                    </div>
                  );
                })}
                {!mode.single && groupedTotal > QUESTIONS_PER_BATCH && (
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      aria-disabled={visibleLimit >= groupedTotal}
                      onClick={showMore}
                    >
                      {visibleLimit < groupedTotal
                        ? "Mostrar mais questões"
                        : visibleStart > 0
                          ? "Fim das questões"
                          : "Todas as questões visíveis"}
                    </Button>
                    <span className="text-sm text-muted-foreground" role="status">
                      Mostrando{" "}
                      {visibleStart > 0
                        ? `${visibleStart + 1}–${visibleStart + shownTotal}`
                        : shownTotal}{" "}
                      de {groupedTotal} {groupBy === "etiqueta" ? "itens nos grupos" : "questões"}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-2 border-b border-border pb-5">
          <h2 className="study-section-title">Seu banco ainda está vazio</h2>
          <p className="text-muted-foreground">
            Cadastre uma questão ou importe de um PDF ou JSON.{" "}
            <Link className="underline" to="/banco-publico">
              Resolver no Banco Público
            </Link>
          </p>
          <Link
            to="/adicionar"
            className="quiet-action ps-0 text-primary-text underline underline-offset-4"
          >
            Cadastrar ou importar JSON <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      )}
    </div>
  );
}

function GroupCheck({
  ids,
  sel,
  onChange,
}: {
  ids: string[];
  sel: Set<string>;
  onChange: (ids: string[], v: boolean) => void;
}) {
  const n = ids.filter((i) => sel.has(i)).length;
  return (
    <input
      type="checkbox"
      className="h-4 w-4 accent-primary"
      aria-label="Selecionar grupo"
      checked={n > 0 && n === ids.length}
      ref={(el) => {
        if (el) el.indeterminate = n > 0 && n < ids.length;
      }}
      onChange={(e) => onChange(ids, e.target.checked)}
    />
  );
}
