import { LoadingBlock, LoadingLine } from "@/components/ui/skeleton";
import { EditorialPageHeading } from "@/components/EditorialPageHeading";
import { ModalityPicker } from "@/components/ModalityPicker";
import { modalityLabel, MODALIDADE_LABELS, type Modalidade, type ExamTaxonomy } from "@/lib/exam-taxonomy";
import { prepareExam } from "@/lib/exam-filters";
import { ConfirmAction } from "@/components/ConfirmAction";
import { isNativeShell } from "@/lib/platform";
import { useStudyMode } from "@/hooks/use-study-mode";
import { BankFilters, BankListControls } from "@/components/BankFilters";
import { canShowFilteredQuestionNav, FilteredQuestionNav, useBankQuestionNavigation } from "@/components/FilteredQuestionNav";
import { QTYPES, TIPO_DB, questionType, useSession } from "@/lib/store";
import { Link, createFileRoute, type SearchSchemaInput } from "@tanstack/react-router";
import { SwipeList } from "@/components/SwipeList";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, ChevronDown, ChevronRight, Pencil, Plus, Search, ShieldCheck, Shuffle, SlidersHorizontal, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PAGE_SIZE, parsePublicSearch, type PublicFilters } from "@/lib/public-query";
import {
  fetchAllPublicSelectionIds,
  fetchPublicExplanation,
  usePublicBank,
  usePublicNavigation,
  type PublicQuestion,
} from "@/lib/public-bank";
import { validateQuestion, type DraftType } from "@/lib/validate";
import { blankFor, buildOptions, TypeFields } from "@/components/TypeFields";
import {
  findPublicImportIdentities,
  getPublicVersions,
  replacePublicImported,
  replacePublicImportedMany,
} from "@/lib/public-duplicate-review";
import { JsonImporter } from "@/components/JsonImporter";
import { useTaxonomyV2 } from "@/lib/use-taxonomy-v2";
import { taxonomyIndex } from "@/lib/canonical-taxonomy";
import { InsertTableButton } from "@/components/RichText";
import { QuestionCard, QuestionExplanation } from "@/components/QuestionCard";
import { usePublicHighlights } from "@/lib/public-highlights";
import { SaveQuestionToNotebook } from "@/components/SaveQuestionToNotebook";
import { NotebookBatchDialog } from "@/components/NotebookBatchDialog";
import { publicNotebookFilters } from "@/lib/notebook-batch";
import { FacetPicker } from "@/components/FacetPicker";
import {
  parseQuestionImagePresentation,
  type QuestionImagePresentation,
} from "@/lib/question-image-presentation";
import { ImagePicker } from "@/components/ImagePicker";
import { cn } from "@/lib/utils";
import { PublicBulkBar } from "@/components/PublicBulkBar";
import { QuestionToCard } from "@/components/QuestionToCard";
import { DuplicateChecker } from "@/components/DuplicateChecker";
import { PublicTagPicker } from "@/components/PublicTagPicker";
import { MAX_PUBLIC_TAGS, publicTagKey } from "@/lib/public-tags";

export const Route = createFileRoute("/banco-publico")({
  head: () => ({
    meta: [
      { title: "Banco Público — Caderno" },
      {
        name: "description",
        content:
          "Resolva as questões do banco geral, com filtros por disciplina, instituição, tipo e ano.",
      },
      { property: "og:title", content: "Banco Público — Caderno" },
      { property: "og:description", content: "Banco geral de questões para todos os usuários." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (input: Partial<PublicFilters> & { assunto?: string } & SearchSchemaInput) =>
    parsePublicSearch(input),
  component: BancoPublico,
});

const PSORTS = {
  padrao: "Padrão",
  "ano-desc": "Ano (recente → antigo)",
  "ano-asc": "Ano (antigo → recente)",
  resp: "Não respondidas primeiro",
  instituicao: "Instituição (A → Z)",
  area: "Área (A → Z)",
  assunto: "Assunto (A → Z)",
} as const;

const STATUS = ["Todas", "Não respondidas", "Respondidas", "Acertadas", "Erradas"] as const;

type FacetField = "area" | "subject" | "banca" | "tipo" | "ano" | "modalidade";

function BancoPublico() {
  const sp = Route.useSearch();
  const navigate = Route.useNavigate();
  const bank = usePublicBank(sp, true, undefined, true);
  const userId = useSession().session?.user.id;
  const { highlights, setHighlights, hasLegacy, importLegacy } = usePublicHighlights(userId, true);
  const { questions, attempts, isAdmin } = bank;
  const { area, subject, banca, tipo, ano, tags, status, sort, page, q } = sp;
  const modalidade = sp.modalidade ?? [];
  const update = (patch: Partial<typeof sp>) => {
    if (Object.keys(patch).some((key) => key !== "page")) clearSelection();
    void navigate({ search: (prev) => ({ ...prev, ...patch, page: patch.page ?? 0 }) });
  };
  const setFacet = (field: FacetField, values: string[]) => {
    update({
      [field]: values,
      ...(field === "area"
        ? {
            subject: subject.filter(
              (s) =>
                !values.length ||
                bank.meta.some(
                  (m) => m.kind === "subject" && m.value === s && values.includes(m.parent),
                ),
            ),
          }
        : {}),
    });
  };
  const toggleField = (field: FacetField, value: string) => {
    const values = sp[field];
    setFacet(
      field,
      values.includes(value) ? values.filter((item) => item !== value) : [...values, value],
    );
  };
  const selectedTagKeys = new Set(tags.map(publicTagKey));
  const toggleTag = (tag: string) => {
    const key = publicTagKey(tag);
    if (selectedTagKeys.has(key))
      update({ tags: tags.filter((value) => publicTagKey(value) !== key) });
    else if (tags.length < MAX_PUBLIC_TAGS) update({ tags: [...tags, tag] });
  };
  const [search, setSearch] = useState(sp.search);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => setSearch(sp.search), [sp.search]);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (search !== sp.search) {
        clearSelection();
        void navigate({ search: (prev) => ({ ...prev, search, page: 0 }), replace: true });
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [search, sp.search, navigate]);
  const [groupBy, setGroupBy] = useState<"nenhum" | "area" | "assunto" | "instituicao" | "ano">(
    "nenhum",
  );
  const [editing, setEditing] = useState<PublicQuestion | "new" | null>(null);
  const [round, setRound] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [selectingAll, setSelectingAll] = useState(false);
  const selectionRequest = useRef<AbortController | null>(null);
  const { page: _page, ...selectionFilters } = sp;
  const filtersKey = JSON.stringify([userId, selectionFilters]);
  const showFilteredNavigation = !isNativeShell && !!userId &&
    canShowFilteredQuestionNav(bank.total, bank.ready && !bank.isPlaceholderData && !bank.error && search === sp.search);
  const sessionGrid = usePublicNavigation(sp, userId, showFilteredNavigation);
  const questionNav = useBankQuestionNavigation(
    filtersKey,
    !bank.isPlaceholderData && !bank.isFetching && !bank.error,
  );
  const clearSelection = () => {
    selectionRequest.current?.abort();
    selectionRequest.current = null;
    setSelectingAll(false);
    setSel(new Set());
  };
  useEffect(() => {
    clearSelection();
    return () => {
      selectionRequest.current?.abort();
    };
  }, [filtersKey]);
  const selectAllResults = async () => {
    if (selectionRequest.current || !userId) return;
    const request = new AbortController();
    selectionRequest.current = request;
    setSelectingAll(true);
    try {
      const ids = await fetchAllPublicSelectionIds(sp, userId, request.signal);
      if (request.signal.aborted) return;
      if (!ids.length) {
        toast.info("Não há resultados para selecionar.");
        return;
      }
      setSel(new Set(ids));
    } catch (error) {
      if (!request.signal.aborted) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Não foi possível selecionar todos os resultados.",
        );
      }
    } finally {
      request.abort();
      if (selectionRequest.current === request) {
        selectionRequest.current = null;
        setSelectingAll(false);
      }
    }
  };
  const list = questions;
  const selectedOnPage = list.filter((question) => sel.has(question.id)).length;
  const pages = Math.max(1, Math.ceil(bank.total / PAGE_SIZE));
  const cur = Math.min(page, pages - 1);
  const mode = useStudyMode(filtersKey, bank.total, page * PAGE_SIZE);
  const paged = mode.single
    ? questions.slice(mode.position % PAGE_SIZE, (mode.position % PAGE_SIZE) + 1)
    : questions;
  const pageNumbers = useMemo(
    () => new Map(questions.map((question, index) => [question.id, page * PAGE_SIZE + index + 1])),
    [page, questions],
  );
  const pickQuestion = (id: string, index: number) => {
    if (mode.single) mode.pick(index);
    const nextPage = Math.floor(index / PAGE_SIZE);
    questionNav.jump(id);
    if (nextPage !== page) {
      void navigate({ search: (prev) => ({ ...prev, page: nextPage }), resetScroll: false });
    } else if (pageNumbers.get(id) !== index + 1 || bank.isPlaceholderData) {
      // An answer can change the membership or ordering while the card stays open for correction.
      void bank.retry();
    }
  };
  useEffect(() => {
    if (bank.ready && !bank.isFetching && page >= pages)
      void navigate({ search: (prev) => ({ ...prev, page: pages - 1 }), replace: true });
  }, [bank.ready, bank.isFetching, page, pages, navigate]);
  const handleShuffle = () => {
    setGroupBy("nenhum");
    update({ sort: "random", seed: crypto.randomUUID() });
  };
  const go = (p: number) => {
    update({ page: Math.min(Math.max(p, 0), pages - 1) });
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  const metaValues = (kind: string) =>
    [
      ...new Set(
        bank.meta
          .filter(
            (m) =>
              m.kind === kind && (kind !== "subject" || !area.length || area.includes(m.parent)),
          )
          .map((m) => m.value),
      ),
    ].sort();
  const metaCounts = (kind: string): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const m of bank.meta) {
      if (m.kind !== kind) continue;
      if (kind === "subject" && area.length && !area.includes(m.parent)) continue;
      out[m.value] = (out[m.value] ?? 0) + Number(m.n);
    }
    return out;
  };
  const pager = pages > 1 && (
    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border py-2 text-sm">
      <Button
        variant="outline"
        size="sm"
        disabled={cur === 0 || bank.isFetching}
        onClick={() => go(cur - 1)}
      >
        ← Anterior
      </Button>
      <label className="flex items-center gap-2">
        Página{" "}
        <input
          aria-label="Página"
          type="number"
          min={1}
          max={pages}
          value={cur + 1}
          className="tag-input w-20"
          onChange={(e) => go(Number(e.target.value) - 1)}
        />{" "}
        de {pages}
      </label>
      <Button
        variant="outline"
        size="sm"
        disabled={cur >= pages - 1 || bank.isFetching}
        onClick={() => go(cur + 1)}
      >
        Próxima →
      </Button>
    </div>
  );

  const groups = useMemo(() => {
    if (mode.exam || mode.single || groupBy === "nenhum")
      return [["Todas", paged]] as [string, typeof paged][];
    const m = new Map<string, typeof paged>();
    paged.forEach((q) => {
      const k =
        groupBy === "area"
          ? q.area
          : groupBy === "assunto"
            ? q.subject
            : groupBy === "instituicao"
              ? (q.instituicao ?? "Sem instituição")
              : q.ano
                ? String(q.ano)
                : "Sem ano";
      m.set(k, [...(m.get(k) ?? []), q]);
    });
    return [...m.entries()].sort((a, b) =>
      groupBy === "ano" ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]),
    );
  }, [paged, groupBy, mode.exam, mode.single]);

  const right = bank.stats?.right ?? 0;
  const done = bank.stats?.done ?? 0;

  const typeLabels = new Map<string, string>(QTYPES.map((label) => [TIPO_DB[label], label]));
  const activeFilters = [
    ...area.map((value) => ({
      key: `area:${value}`,
      label: "Área",
      value,
      remove: () => toggleField("area", value),
    })),
    ...subject.map((value) => ({
      key: `subject:${value}`,
      label: "Assunto",
      value,
      remove: () => toggleField("subject", value),
    })),
    ...banca.map((value) => ({
      key: `banca:${value}`,
      label: "Instituição",
      value,
      remove: () => toggleField("banca", value),
    })),
    ...(sp.origem ? [{key:"origem",label:"Caderno / edição",value:sp.origem,remove:()=>update({origem:""})}] : []),
    ...modalidade.map((value) => ({ key: "modalidade:"+value, label: "Modalidade", value: modalityLabel(value), remove: () => setFacet("modalidade", modalidade.filter(t=>t!==value)) })),
    ...tipo.map((value) => ({
      key: `tipo:${value}`,
      label: "Tipo",
      value: typeLabels.get(value) ?? value,
      remove: () => toggleField("tipo", value),
    })),
    ...ano.map((value) => ({
      key: `ano:${value}`,
      label: "Ano",
      value,
      remove: () => toggleField("ano", value),
    })),
    ...tags.map((value) => ({
      key: `tag:${publicTagKey(value)}`,
      label: "Tag",
      value,
      remove: () => toggleTag(value),
    })),
    ...(status !== STATUS[0]
      ? [
          {
            key: "status",
            label: "Situação",
            value: status === "review" ? "Em revisão" : status,
            remove: () => update({ status: STATUS[0] }),
          },
        ]
      : []),
    ...(q
      ? [
          {
            key: "q",
            label: "Questão",
            value: "Questão específica",
            remove: () => update({ q: "" }),
          },
        ]
      : []),
  ];
  const moreFilters =
    banca.length + tipo.length + ano.length + modalidade.length + tags.length + Number(!!sp.origem) + Number(status !== STATUS[0]);
  const clearFilters = () => {
    searchInput.current?.focus();
    setSearch("");
    update({
      search: "",
      area: [],
      subject: [],
      banca: [],
      modalidade: [],
      origem: "",
      tipo: [],
      ano: [],
      tags: [],
      status: STATUS[0],
      q: "",
    });
  };

  const studyControls = mode.controls((i) => {
    const item = showFilteredNavigation ? sessionGrid.data?.[i] : undefined;
    if (item) pickQuestion(item.id, i);
    else {
      mode.pick(i);
      go(Math.floor(i / PAGE_SIZE));
    }
  }, bank.isFetching || bank.isPlaceholderData);
  const simulate = (
    <Link
      className={isNativeShell ? "quiet-action" : "public-bank-sim quiet-action"}
      to="/simulado"
      title="Criar simulado com área, assuntos, instituição, ano e tags"
      onClick={() =>
        prepareExam(userId, {
          source: "publico",
          areas: area,
          subjects: subject,
          institutions: banca,
          modalidade,
          ...(sp.origem ? { origem: sp.origem } : {}),
          years: ano,
          tags,
          unanswered: status === "Não respondidas",
        })
      }
    >
      {isNativeShell
        ? "Criar simulado com área, assuntos, instituição, ano e tags"
        : "Criar simulado"}
    </Link>
  );

  return (
    <div className="mx-auto w-full bank-page max-w-4xl space-y-5 pb-4 sm:space-y-7">
      <header className="editorial-bank-header">
        {isNativeShell ? <h1 className="study-title">Banco Público</h1> : <EditorialPageHeading kicker="Prática / Questões" title="Banco Público" description="Explore questões por tema, instituição ou prova e acompanhe suas respostas." art="questoes" />}
        <dl className="editorial-bank-stats flex gap-5 text-sm tabular-nums sm:gap-6">
          {(
            [
              ["Questões", bank.stats?.total ?? bank.total],
              ["Respondidas", done],
              ["Acertos", right],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex flex-wrap items-baseline gap-x-1.5">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">
                {bank.statsLoading ? (
                  <LoadingLine label={`Carregando ${label.toLowerCase()}…`} className="h-5 w-12" />
                ) : bank.statsError ? <span aria-label="Indisponível">—</span> : value.toLocaleString("pt-BR")}
              </dd>
            </div>
          ))}
        </dl>
      </header>


      {hasLegacy && (
        <div className="status-panel flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">Há grifos antigos sem conta associada neste dispositivo.</p>
          <Button type="button" variant="outline" onClick={importLegacy}>
            Recuperar grifos na minha conta
          </Button>
        </div>
      )}
      {isAdmin && !isNativeShell ? (
        <details className="public-admin-tools">
          <summary className="public-admin-summary">
            <span className="public-admin-accent-icon"><SlidersHorizontal aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-2xl font-semibold">Gerenciar Banco Público</span>
              <span className="mt-1 block text-sm text-muted-foreground">Organize e mantenha o banco de questões atualizado.</span>
            </span>
            <span className="public-admin-badge"><ShieldCheck aria-hidden="true" className="size-3.5" /> Administrador</span>
            <ChevronDown aria-hidden="true" className="public-admin-collapse size-4" />
          </summary>
          <div className="public-admin-content">
            <p className="public-admin-section-label">Ações rápidas</p>
            <div className="public-admin-quick">
              <button type="button" className="public-admin-action" aria-label="Adicionar questão" onClick={() => setEditing("new")}>
                <span className="public-admin-action-icon"><Plus aria-hidden="true" /></span>
                <span className="min-w-0 flex-1 text-start">
                  <span className="block font-semibold">Adicionar questão</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">Criar uma nova questão manualmente.</span>
                </span>
                <ChevronRight aria-hidden="true" className="public-admin-action-chevron" />
              </button>
              <DuplicateChecker presentation="admin" onDone={() => {
                void bank.retry();
                setRound((r) => r + 1);
              }} />
            </div>
            <p className="public-admin-section-label">Importação em lote</p>
            <JsonImporter
              presentation="admin"
              publicTags
              title="Importar questões por JSON"
              loadExisting={findPublicImportIdentities}
              loadSavedVersions={getPublicVersions}
              recheckExisting={findPublicImportIdentities}
              onReplace={replacePublicImported}
              onReplaceMany={replacePublicImportedMany}
              onWritesSettled={bank.refreshAfterImport}
              onImport={async (items) => {
                await bank.saveMany(
                  items.map((q) => ({ ...q, images: q.images ?? [] })),
                  { refresh: false },
                );
              }}
            />
            {done > 0 && (
              <div className="public-admin-sensitive">
                <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <AlertTriangle aria-hidden="true" className="size-4 shrink-0" /> Progresso pessoal · ação irreversível
                </span>
                <ConfirmAction
                  presentation="admin"
                  label="Resetar progresso"
                  scope={"Apagar seu progresso em " + done + " questões do Banco Público, independentemente dos filtros."}
                  action={async () => {
                    await bank.reset();
                    setRound((r) => r + 1);
                  }}
                />
              </div>
            )}
          </div>
        </details>
      ) : (isAdmin || done > 0) && (
        <details open={isNativeShell || undefined} className="bank-tools">
          <summary className="web-only quiet-action">
            <SlidersHorizontal aria-hidden="true" className="size-4" />
            {isAdmin ? "Gerenciar banco" : "Gerenciar progresso"}
            <ChevronDown aria-hidden="true" className="size-4" />
          </summary>
          <div className="flex flex-wrap gap-2">
            {isAdmin && (
              <Button variant="outline" onClick={() => setEditing("new")}>
                Adicionar questão
              </Button>
            )}
            {isAdmin && (
              <DuplicateChecker
                onDone={() => {
                  void bank.retry();
                  setRound((r) => r + 1);
                }}
              />
            )}
            {done > 0 && (
              <ConfirmAction
                label="Resetar progresso"
                scope={
                  "Apagar seu progresso em " +
                  done +
                  " questões do Banco Público, independentemente dos filtros."
                }
                action={async () => {
                  await bank.reset();
                  setRound((r) => r + 1);
                }}
              />
            )}
          </div>
          {isAdmin && (
            <details className="border-b border-border pb-2">
              <summary className="min-h-11 cursor-pointer rounded-sm py-2 text-sm font-medium">
                Importar JSON no Banco Público
              </summary>
              <JsonImporter
                publicTags
                title="Importar questões por JSON"
                loadExisting={findPublicImportIdentities}
              loadSavedVersions={getPublicVersions}
                recheckExisting={findPublicImportIdentities}
                onReplace={replacePublicImported}
              onReplaceMany={replacePublicImportedMany}
                onWritesSettled={bank.refreshAfterImport}
                onImport={async (items) => {
                  await bank.saveMany(
                    items.map((q) => ({ ...q, images: q.images ?? [] })),
                    { refresh: false },
                  );
                }}
              />
            </details>
          )}
        </details>
      )}
      {isAdmin && editing === "new" && (
        <PublicForm q={null} onClose={() => setEditing(null)} onSave={bank.save} />
      )}

      <div className={isNativeShell ? "contents" : "bank-layout"}>
        <div className={isNativeShell ? "contents" : "bank-sidebar"}>
          <section
            className="bank-filter-panel public-filters grid gap-3 border-b border-border pb-3"
            aria-label="Busca e filtros"
          >
            <h2 className="web-only study-section-title">Filtros</h2>
            <BankFilters
              total={
                bank.ready && !bank.isPlaceholderData && search === sp.search
                  ? bank.total
                  : undefined
              }
              count={activeFilters.length}
              search={
                <div className="min-w-0">
                  <label htmlFor="public-search" className="sr-only">
                    Buscar questões
                  </label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute start-3 top-3.5 size-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <input
                      id="public-search"
                      ref={searchInput}
                      className="field block ps-9 pe-12"
                      placeholder="Buscar…"
                      value={search}
                      onChange={(e) => {
                        clearSelection();
                        setSearch(e.target.value);
                      }}
                    />
                    {search && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="absolute end-0 top-0 size-11"
                        aria-label="Limpar busca"
                        onClick={() => {
                          setSearch("");
                          update({ search: "" });
                          searchInput.current?.focus();
                        }}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
              }
              primary={
                <div className="grid grid-cols-2 gap-2 sm:contents">
                  <FacetPicker
                    label="Área"
                    options={metaValues("area")}
                    selected={area}
                    counts={metaCounts("area")}
                    onChange={(value) => toggleField("area", value)}
                    onClear={() => setFacet("area", [])}
                  />
                  <FacetPicker
                    label="Assunto"
                    options={metaValues("subject")}
                    selected={subject}
                    counts={metaCounts("subject")}
                    onChange={(value) => toggleField("subject", value)}
                    onClear={() => setFacet("subject", [])}
                  />
                </div>
              }
              applied={
                (activeFilters.length > 0 || search) && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <ul className="contents" aria-label="Filtros ativos">
                      {activeFilters.map(({ key, label, value, remove }) => (
                        <li key={key} className="max-w-full">
                          <button
                            type="button"
                            className="chip chip-active inline-flex min-h-11 max-w-full items-center gap-2 text-start"
                            onClick={(event) => {
                              const next =
                                event.currentTarget.parentElement?.nextElementSibling?.querySelector(
                                  "button",
                                );
                              (next ?? searchInput.current)?.focus();
                              remove();
                            }}
                            aria-label={`Remover filtro ${label.toLowerCase()}: ${value}`}
                          >
                            <span className="min-w-0 break-words">{value}</span>
                            <X className="size-4 shrink-0" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      className="quiet-action underline underline-offset-4"
                      onClick={clearFilters}
                    >
                      Limpar filtros
                    </button>
                  </div>
                )
              }
              trigger={
                <>
                  <SlidersHorizontal className="size-4" aria-hidden="true" /> Mais filtros
                  {moreFilters > 0 && ` (${moreFilters})`}
                  <ChevronDown className="size-4 group-open:rotate-180" aria-hidden="true" />
                </>
              }
            >
              <div className="grid min-w-0 gap-4 border-t border-border pt-3">
                <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
                  <FacetPicker
                    label="Tipo"
                    options={QTYPES}
                    selected={tipo.map((value) => typeLabels.get(value) ?? value)}
                    onChange={(value) =>
                      toggleField("tipo", TIPO_DB[value as keyof typeof TIPO_DB] ?? value)
                    }
                    onClear={() => setFacet("tipo", [])}
                  />
                  <FacetPicker
                    label="Instituição"
                    options={metaValues("institution")}
                    selected={banca}
                    counts={metaCounts("institution")}
                    onChange={(value) => toggleField("banca", value)}
                    onClear={() => setFacet("banca", [])}
                  />
                  <ModalityPicker meta={bank.meta} selected={modalidade} onChange={(values)=>setFacet("modalidade",values)} />
                  <FacetPicker
                    label="Ano"
                    options={metaValues("ano").reverse()}
                    selected={ano}
                    counts={metaCounts("ano")}
                    onChange={(value) => toggleField("ano", value)}
                    onClear={() => setFacet("ano", [])}
                  />
                </div>
                <PublicTagPicker
                  tags={tags}
                  onChange={(tags) => update({ tags })}
                  areas={area}
                  subjects={subject}
                />
                <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
                  Situação da resposta
                  <select
                    className="field"
                    value={status}
                    onChange={(e) => update({ status: e.target.value as PublicFilters["status"] })}
                  >
                    {STATUS.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                    {status === "review" && <option value="review">Em revisão</option>}
                  </select>
                </label>
              </div>
            </BankFilters>
          </section>
          {showFilteredNavigation && (
            <FilteredQuestionNav
              entries={sessionGrid.data ?? []}
              current={questionNav.current}
              pending={questionNav.pending}
              loading={sessionGrid.isLoading}
              error={sessionGrid.isError && !sessionGrid.data}
              retry={() => {
                void sessionGrid.refetch();
              }}
              onPick={pickQuestion}
            />
          )}
        </div>

        <section
          ref={questionNav.resultsRef}
          className="bank-results min-w-0 space-y-4"
          aria-labelledby="public-results"
        >
          {isNativeShell && !mode.single && simulate}
          {(mode.single || isNativeShell) && studyControls}
          {!mode.single && (
            <BankListControls
              studyControls={studyControls}
              simulation={simulate}
              heading={
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 sm:block">
                  <h2 id="public-results" className="study-section-title">
                    Questões
                  </h2>
                  {bank.ready && !bank.error && (
                    <p className="mt-1 text-sm text-muted-foreground" role="status">
                      {bank.isFetching
                        ? "Atualizando…"
                        : `${bank.total.toLocaleString("pt-BR")} ${bank.total === 1 ? "resultado" : "resultados"}`}
                    </p>
                  )}
                </div>
              }
              order={
                <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 sm:w-auto">
                  <label className="grid min-w-0 gap-1 text-sm text-muted-foreground">
                    Ordenar
                    <select
                      className="field max-w-44 text-sm"
                      value={sort}
                      onChange={(e) => {
                        if (e.target.value === "random") handleShuffle();
                        else update({ sort: e.target.value as keyof typeof PSORTS });
                      }}
                    >
                      {Object.entries(PSORTS).map(([key, label]) => (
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
                      onChange={(e) => setGroupBy(e.target.value as typeof groupBy)}
                    >
                      <option value="nenhum">Sem grupos</option>
                      <option value="area">Por área</option>
                      <option value="assunto">Por assunto</option>
                      <option value="instituicao">Por instituição</option>
                      <option value="ano">Por ano</option>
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
              {userId && (
                <NotebookBatchDialog
                  key={userId}
                  userId={userId}
                  bank="public"
                  compactTrigger={!isNativeShell}
                  initialFilters={publicNotebookFilters(sp)}
                />
              )}
              {list.length > 0 && !bank.isPlaceholderData && (
                <div className="flex flex-wrap gap-2">
                  {!isAdmin && userId && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={
                        selectingAll || bank.isFetching || !!bank.error || search !== sp.search
                      }
                      onClick={() => void selectAllResults()}
                    >
                      {selectingAll
                        ? "Selecionando…"
                        : `Selecionar todos (${bank.total.toLocaleString("pt-BR")})`}
                    </Button>
                  )}
                  {(isAdmin || bank.total > PAGE_SIZE) && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      disabled={selectingAll || search !== sp.search}
                      aria-label={`Selecionar desta página (${list.length})`}
                      onClick={() =>
                        setSel(
                          (previous) =>
                            new Set([...previous, ...list.map((question) => question.id)]),
                        )
                      }
                    >
                      {isNativeShell ? "Selecionar desta página" : "Selecionar página"} (
                      {list.length})
                    </Button>
                  )}
                </div>
              )}
            </BankListControls>
          )}
          {selectingAll && (
            <p role="status" className="text-sm text-muted-foreground">
              Carregando a seleção de todas as páginas…
            </p>
          )}
          {!mode.single && sel.size > 0 && !selectingAll && (
            <PublicBulkBar
              ids={[...sel]}
              onDone={clearSelection}
              adminActions={
                isAdmin && !bank.isPlaceholderData && selectedOnPage === sel.size
                  ? { update: bank.updateMany, remove: bank.removeMany }
                  : undefined
              }
            />
          )}

          {bank.error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive bg-destructive-soft p-4 text-destructive"
            >
              <span>{bank.error.message}</span>
              <Button variant="outline" onClick={() => void bank.retry()}>
                Tentar novamente
              </Button>
            </div>
          )}
          {(!bank.ready || (bank.isPlaceholderData && (mode.single || !list.length))) && !bank.error && (
            <LoadingBlock kind="question" label="Carregando questões…" />
          )}
          {bank.ready && !bank.isPlaceholderData && list.length === 0 && !bank.error && (
            <p className="status-panel">Nenhuma questão encontrada.</p>
          )}
          {bank.ready &&
            list.length > 0 &&
            (() => {
              let n = cur * PAGE_SIZE;
              return (
                <>
                  {!mode.single && pager && <div className="hidden md:block">{pager}</div>}
                  {!(mode.single && bank.isPlaceholderData) &&
                    groups.map(([name, qs]) => {
                      const questionList = (
                        <SwipeList
                          className="space-y-5"
                          offset={n}
                          grandTotal={bank.total}
                          resetKey={`${cur}-${groupBy}-${sort}-${filtersKey}`}
                          {...(groupBy === "nenhum"
                            ? {
                                page: cur,
                                totalPages: pages,
                                onNextPage: () => go(cur + 1),
                                onPrevPage: () => go(cur - 1),
                              }
                            : {})}
                        >
                          {qs.map((question) => {
                            n++;
                            return renderQuestion(
                              question,
                              isNativeShell ? n : (pageNumbers.get(question.id) ?? n),
                            );
                          })}
                        </SwipeList>
                      );
                      return mode.exam || mode.single || groupBy === "nenhum" ? (
                        <div key={name}>{questionList}</div>
                      ) : (
                        <details key={name} open className="group-section space-y-3">
                          <summary className="group-summary">
                            <span className="font-display text-xl">{name}</span>
                            <span className="text-sm text-muted-foreground">
                              {qs.length} {qs.length === 1 ? "questão" : "questões"} ·{" "}
                              {qs.filter((question) => attempts[question.id]?.correct).length}{" "}
                              acertos
                            </span>
                          </summary>
                          {questionList}
                        </details>
                      );
                    })}
                  {!mode.single && pager}
                </>
              );
            })()}
        </section>
      </div>
    </div>
  );

  function renderQuestion(q: PublicQuestion, i: number) {
    const attempt = attempts[q.id];
    const explanationSource =
      q.explanationDeferred && userId
        ? { owner: userId, load: (signal: AbortSignal) => fetchPublicExplanation(q.id, signal) }
        : undefined;
    const edit = (explanation: string | null) => (
      <PublicForm
        key={q.id}
        q={{ ...q, explanation }}
        onClose={() => setEditing(null)}
        onSave={bank.save}
      />
    );
    const metadata =
      q.instituicao || q.ano || q.modalidade ? (
        <span>{[q.instituicao, q.ano, q.modalidade ? modalityLabel(q.modalidade==="r_mais" && q.especialidade_prova ? "r_mais:"+q.especialidade_prova : q.modalidade) : null].filter(Boolean).join(" · ")}</span>
      ) : null;
    const actions =
      q.tags.length > 0 || (isNativeShell && (isAdmin || attempt)) ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-2 text-sm">
          {q.tags.map((tag) => {
            const key = publicTagKey(tag);
            const active = selectedTagKeys.has(key);
            return (
              <button
                key={key}
                type="button"
                className={cn(
                  "quiet-action max-w-full break-words text-start underline decoration-border underline-offset-4",
                  active && "text-primary-text",
                )}
                aria-pressed={active}
                disabled={!active && tags.length >= MAX_PUBLIC_TAGS}
                onClick={() => toggleTag(tag)}
              >
                {tag}
              </button>
            );
          })}
          {isNativeShell && attempt && (
            <ConfirmAction
              label="Refazer"
              scope="Limpar o progresso de uma questão do Banco Público."
              action={async () => {
                await bank.reset([q.id]);
                setRound((r) => r + 1);
              }}
            />
          )}
          {isNativeShell && isAdmin && (
            <span className="ms-auto flex gap-2">
              <Button
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label="Editar questão"
                onClick={() => setEditing(q)}
              >
                <Pencil aria-hidden="true" />
              </Button>
              <ConfirmAction
                label="Excluir questão"
                scope={
                  "Excluir uma questão do Banco Público para todos os usuários. " +
                  q.statement.slice(0, 120)
                }
                action={() => bank.remove(q.id)}
              />
            </span>
          )}
        </div>
      ) : null;

    return (
      <div
        key={q.id + round}
        className="min-w-0"
        data-bank-question={isNativeShell ? undefined : q.id}
        tabIndex={isNativeShell ? undefined : -1}
        aria-label={isNativeShell ? undefined : `Questão ${i}`}
        role={isNativeShell ? undefined : "group"}
      >
        {isAdmin && editing !== "new" && editing?.id === q.id ? (
          <>
            {explanationSource ? (
              <QuestionExplanation
                id={q.id}
                source={explanationSource}
                onCancel={() => setEditing(null)}
              >
                {edit}
              </QuestionExplanation>
            ) : (
              edit(q.explanation)
            )}
            {actions}
          </>
        ) : (
          <QuestionCard
            q={q}
            explanationSource={explanationSource}
            index={i}
            attempt={attempt}
            selected={sel.has(q.id)}
            {...(!mode.single && {
              onSelect: (checked: boolean) =>
                setSel((previous) => {
                  if (bank.isPlaceholderData || selectingAll) return previous;
                  const next = new Set(previous);
                  if (checked) next.add(q.id);
                  else next.delete(q.id);
                  return next;
                }),
            })}
            onAnswer={(selected, ms, response) => {
              const saved = bank.answer(q, selected, response, ms);
              if (!isNativeShell) void saved.catch((error: Error) => toast.error(error.message));
            }}
            {...(!isNativeShell && { onPendingEvaluation: questionNav.setPendingEvaluation })}
            highlights={highlights[q.id] ?? []}
            {...(userId && { onHighlights: (h: string[]) => setHighlights(q.id, h) })}
            notebookAction={<SaveQuestionToNotebook bank="public" questionId={q.id} />}
            reportable
            layout="study"
            publicMetadata={metadata}
            publicActions={actions}
            {...(!isNativeShell && attempt && {
              redo: {
                scope: "Limpar o progresso de uma questão do Banco Público.",
                run: async () => {
                  await bank.reset([q.id]);
                  setRound((r) => r + 1);
                },
              },
            })}
            {...(!isNativeShell && isAdmin && {
              onEdit: () => setEditing(q),
              remove: {
                scope: "Excluir uma questão do Banco Público para todos os usuários. " + q.statement.slice(0, 120),
                run: () => bank.remove(q.id),
              },
              attention: {
                required: q.attention_required === true,
                set: (required: boolean) => bank.setAttention(q.id, required),
              },
            })}
          />
        )}
      </div>
    );
  }
}

function PublicForm({
  q,
  onClose,
  onSave,
}: {
  q: PublicQuestion | null;
  onClose: () => void;
  onSave: ReturnType<typeof usePublicBank>["save"];
}) {
  const initType: DraftType = q ? questionType(q) : "Fechadas";
  const [f, setF] = useState({
    area: q?.area ?? "",
    subject: q?.subject ?? "",
    instituicao: q?.instituicao ?? "",
    modalidade: q?.modalidade ?? "", especialidade_prova: q?.especialidade_prova ?? "", subtipo_prova: q?.subtipo_prova ?? "",
    ano: q?.ano ? String(q.ano) : "",
    statement: q?.statement ?? "",
    explanation: q?.explanation ?? "",
  });
  const [tipo, setTipo] = useState<DraftType>(initType);
  const [texts, setTexts] = useState<string[]>(
    q && (initType === "Fechadas" || initType === "V/F")
      ? q.options.map((o) => o.text)
      : blankFor(initType).texts,
  );
  const [answer, setAnswer] = useState(q?.answer ?? blankFor(initType).answer);
  const [images, setImages] = useState<string[]>(q?.images ?? []);
  const [captions, setCaptions] = useState(q?.imagePresentation?.captions ?? []);
  const [layout, setLayout] = useState<QuestionImagePresentation["layout"]>(
    q?.imagePresentation?.layout ?? "stacked",
  );
  const [editedTags, setTags] = useState<string[]>();
  const tags = editedTags ?? q?.tags ?? [];
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState(false);
  const taxonomy = useTaxonomyV2();
  const reviewIndex = useMemo(() => taxonomy.data ? taxonomyIndex(taxonomy.data) : null, [taxonomy.data]);
  const currentTaxonomy = { area: f.area.trim() || "Geral", subject: f.subject.trim() };
  const taxonomyChanged = !q || q.area !== currentTaxonomy.area || q.subject !== currentTaxonomy.subject;
  const pendingTaxonomy = taxonomyChanged && currentTaxonomy.subject ? reviewIndex?.review(currentTaxonomy) : undefined;
  const pendingKey = pendingTaxonomy && pendingTaxonomy.kind !== "canonical" ? JSON.stringify(currentTaxonomy) : null;
  const [acceptedPending, setAcceptedPending] = useState<string | null>(null);
  const inp = "w-full rounded border border-border bg-card px-2 py-1.5 text-sm";
  async function submit() {
    const built = buildOptions(tipo, texts, answer);
    const err = validateQuestion({
      ...f,
      options: built.options,
      answer: built.answer ?? "",
      tipo,
    });
    if (err) {
      toast.error(err);
      return;
    }
    if (pendingKey && acceptedPending !== pendingKey) {
      toast.error("Confira a classificação taxonômica antes de salvar.");
      return;
    }
    setBusy(true);
    try {
      const presentation = parseQuestionImagePresentation({ captions, layout }, images.length);
      await onSave(
        {
          area: f.area.trim() || "Geral",
          subject: f.subject.trim(),
          instituicao: f.instituicao.trim() || null,
          modalidade: (f.modalidade as Modalidade) || null,
          especialidade_prova: f.modalidade==="r_mais" ? f.especialidade_prova.trim() || null : null,
          subtipo_prova: f.modalidade==="r_mais" ? (f.subtipo_prova as ExamTaxonomy["subtipo_prova"]) || null : null,
          ano: f.ano ? Number(f.ano) : null,
          statement: f.statement.trim(),
          answer: built.answer?.toUpperCase() ?? null,
          explanation: f.explanation.trim() || null,
          options: built.options,
          images,
          imagePresentation:
            presentation ??
            (q?.imagePresentation ? { layout: "stacked", captions: [] } : undefined),
          ...(editedTags === undefined ? {} : { tags: editedTags }),
        },
        q?.id,
      );
      toast.success("Questão salva");
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="paper-card space-y-3 p-5">
      <h2 className="font-display text-2xl">{q ? "Editar questão" : "Nova questão pública"}</h2>
      <div className="grid grid-cols-2 gap-3">
        <input
          className={inp}
          aria-label="Área"
          placeholder="Área"
          value={f.area}
          onChange={(e) => setF({ ...f, area: e.target.value })}
        />
        <input
          className={inp}
          aria-label="Disciplina ou assunto"
          placeholder="Disciplina/assunto *"
          value={f.subject}
          onChange={(e) => setF({ ...f, subject: e.target.value })}
        />
        <input
          className={inp}
          aria-label="Instituição"
          placeholder="Instituição"
          value={f.instituicao}
          onChange={(e) => setF({ ...f, instituicao: e.target.value })}
        />
        <input
          className={inp}
          aria-label="Ano"
          placeholder="Ano"
          inputMode="numeric"
          value={f.ano}
          onChange={(e) => setF({ ...f, ano: e.target.value })}
        />
      </div>
      {pendingKey && pendingTaxonomy && <div className="rounded-lg border border-border p-3 text-sm space-y-2">
        <p>{pendingTaxonomy.reason}</p>
        {!!pendingTaxonomy.suggestions.length && <p className="text-xs">Sugestões: {pendingTaxonomy.suggestions.map(s => s.area + " · " + s.subject).join("; ")}.</p>}
        <label className="flex gap-2 items-start"><input type="checkbox" checked={acceptedPending === pendingKey} onChange={event => setAcceptedPending(event.target.checked ? pendingKey : null)} />Preservar o rótulo informado, sem reclassificação automática.</label>
      </div>}
      <label className="grid gap-1 text-sm">Modalidade
        <select aria-label="Modalidade" className={inp} value={f.modalidade} onChange={e=>setF({...f,modalidade:e.target.value as Modalidade,especialidade_prova:"",subtipo_prova:""})}>
          <option value="">Não identificada</option>
          {Object.entries(MODALIDADE_LABELS).filter(([k])=>k!=="nao_identificada").map(([k,v])=><option value={k} key={k}>{k==="r_mais"?"R+":v}</option>)}
        </select>
      </label>
      {f.modalidade==="r_mais" && <div className="grid gap-2 sm:grid-cols-2">
        <input aria-label="Especialidade da prova R+" placeholder="Especialidade R+" className={inp} value={f.especialidade_prova} onChange={e=>setF({...f,especialidade_prova:e.target.value})}/>
        <select aria-label="Subtipo da prova R+" className={inp} value={f.subtipo_prova} onChange={e=>setF({...f,subtipo_prova:e.target.value as NonNullable<ExamTaxonomy["subtipo_prova"]>})}>
          <option value="">Subtipo não identificado</option><option value="pre_requisito">Pré-requisito</option><option value="ano_adicional">Ano adicional</option><option value="area_atuacao">Área de atuação</option>
        </select>
      </div>}
      {q?.instituicao_original && <p className="text-xs text-muted-foreground">Instituição original: {q.instituicao_original}</p>}
      <PublicTagPicker tags={tags} onChange={setTags} editable disabled={busy} />
      <textarea
        className={inp}
        rows={4}
        aria-label="Enunciado"
        placeholder="Enunciado *"
        value={f.statement}
        onChange={(e) => setF({ ...f, statement: e.target.value })}
      />
      <InsertTableButton lists onInsert={(t) => setF((x) => ({ ...x, statement: x.statement + t }))} />
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">Imagens</p>
        <ImagePicker
          images={images}
          onChange={setImages}
          captions={captions}
          onCaptionsChange={setCaptions}
        />
        {images.length > 1 && (
          <label className="block max-w-xs space-y-1 text-sm">
            <span>Disposição das imagens</span>
            <select
              className={`${inp} min-h-11`}
              value={layout}
              onChange={(e) =>
                setLayout(e.target.value === "side-by-side" ? "side-by-side" : "stacked")
              }
            >
              <option value="stacked">Uma abaixo da outra</option>
              <option value="side-by-side">Lado a lado</option>
            </select>
            <span className="block text-xs text-muted-foreground">
              Em telas estreitas, as imagens ficam uma abaixo da outra.
            </span>
          </label>
        )}
      </div>
      <TypeFields
        tipo={tipo}
        onTipo={setTipo}
        texts={texts}
        onTexts={setTexts}
        answer={answer}
        onAnswer={setAnswer}
      />
      <textarea
        className={inp}
        rows={3}
        aria-label={tipo === "Discursivas" ? "Resposta modelo" : "Comentário ou explicação"}
        placeholder={
          tipo === "Discursivas" ? "Resposta modelo" : "Comentário/explicação (opcional)"
        }
        value={f.explanation}
        onChange={(e) => setF({ ...f, explanation: e.target.value })}
      />
      <InsertTableButton
        onInsert={(t) => setF((x) => ({ ...x, explanation: x.explanation + t }))}
      />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy || Boolean(pendingKey && acceptedPending !== pendingKey)} onClick={submit}>
          {busy ? "Salvando…" : "Salvar"}
        </button>
        <button className="chip" onClick={onClose}>
          Cancelar
        </button>
        <button className="chip" onClick={() => setCard((v) => !v)}>
          Gerar flashcard
        </button>
      </div>
      {card && (
        <QuestionToCard
          src={{
            images,
            area: f.area,
            subject: f.subject,
            statement: f.statement,
            explanation: f.explanation,
            ...(() => {
              const b = buildOptions(tipo, texts, answer);
              return { options: b.options, answer: b.answer ?? "" };
            })(),
          }}
          onClose={() => setCard(false)}
        />
      )}
    </div>
  );
}
