import { StackedNotebooksHeroIllustration } from "@/components/EditorialIllustrations";
import { readLastStudyTopic, saveLastStudyTopic } from "@/lib/dashboard-today";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { Ellipsis, FileArchive, FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/store";
import { SummaryReader } from "@/components/SummaryReader";
import { Button } from "@/components/ui/button";
import { SummaryEditor, type SummaryEditorHandle } from "@/components/SummaryEditor";
import { SummaryWorkspace } from "@/components/SummaryWorkspace";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useQuery } from "@tanstack/react-query";
import {
  SUMMARY_PAGE_SIZE, useInvalidateSummaryCatalog, useSummaryCatalog, useSummaryDetail, useSummaryExcerpts,
  type SummaryMetadata,
} from "@/lib/summary-catalog";
import { discardSummaryDraft, newSummaryDraftId, readSummaryDraft, summaryDraftKey, writeSummaryDraft, type SummaryDraft } from "@/lib/summary-draft";

type Tab = "resumo" | "flashcards" | "questoes";
type Search = { area?: string | undefined; subject?: string | undefined; tab?: Tab | undefined };
type MetaRow = { kind: string; value: string; parent: string | null; n: number };
type Deck = { id: string; name: string; description: string | null; area: string; subject: string };

export const Route = createFileRoute("/area-estudo")({
  head: () => ({
    meta: [
      { title: "Área de Estudo — Caderno" },
      { name: "description", content: "Resumo, flashcards e questões de cada assunto em um só lugar." },
      { property: "og:title", content: "Área de Estudo — Caderno" },
      { property: "og:description", content: "Resumo, flashcards e questões de cada assunto em um só lugar." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    area: typeof s["area"] === "string" && s["area"] ? s["area"] : undefined,
    subject: typeof s["subject"] === "string" && s["subject"] ? s["subject"] : undefined,
    tab: s["tab"] === "resumo" || s["tab"] === "flashcards" || s["tab"] === "questoes" ? s["tab"] : undefined,
  }),
  component: AreaEstudo,
});

const sel = "field text-sm";
const byName = (a: string, b: string) => a.localeCompare(b, "pt-BR");
const dateInPtBr = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "UTC" });

function SummaryBadges({ summary }: { summary: SummaryMetadata }) {
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span>{summary.area}</span>
      {summary.subject !== summary.area && <span>· {summary.subject}</span>}
      <span className="tag">{summary.is_public ? "Público" : "Privado"}</span>
    </span>
  );
}

function SummaryRow({
  summary,
  own,
  excerpt,
  onOpen,
}: {
  summary: SummaryMetadata;
  own: boolean;
  excerpt: string | undefined;
  onOpen: () => void;
}) {
  const lastUpdate = new Date(summary.updated_at);
  return (
    <button
      type="button"
      id={`resumo-card-${summary.id}`}
      className="flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-md px-2 py-3.5 text-start transition-colors hover:bg-muted sm:px-3"
      onClick={onOpen}
    >
      <FileText aria-hidden="true" className="mt-1 size-[18px] shrink-0 text-muted-foreground" />
      <span className="grid min-w-0 flex-1 gap-1.5">
        <span className="break-words font-display text-xl font-semibold">{summary.title}</span>
        <SummaryBadges summary={summary} />
        <span className="line-clamp-2 break-words text-sm text-muted-foreground">{excerpt === "" ? "Sem prévia de texto." : excerpt ?? " "}</span>
        <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          {own && <span>Você</span>}
          {Number.isFinite(lastUpdate.getTime()) && (
            <time dateTime={summary.updated_at}>Atualizado em {dateInPtBr.format(lastUpdate)}</time>
          )}
        </span>
      </span>
    </button>
  );
}

function AreaEstudo() {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  return <StudyCatalog key={userId} userId={userId} />;
}

function StudyCatalog({ userId }: { userId: string | null }) {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [previousTopic] = useState(() => readLastStudyTopic(userId ?? undefined));
  const tab: Tab = search.tab ?? "resumo";

  const lastTopic = search.area && search.subject
    ? { area: search.area, subject: search.subject, tab }
    : !search.area && !search.subject ? previousTopic : null;

  const catalog = useSummaryCatalog(userId);
  const invalidateCatalog = useInvalidateSummaryCatalog(userId);
  const deckQuery = useQuery({
    queryKey: ["study-decks", userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("flashcard_decks").select("id,name,description,area,subject")
        .eq("user_id", userId!).order("name").abortSignal(signal);
      if (error) throw error;
      return data as Deck[];
    },
  });
  const metaQuery = useQuery({
    queryKey: ["public-meta", userId],
    enabled: !!userId,
    staleTime: 10 * 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("get_public_filter_meta").abortSignal(signal);
      if (error) throw error;
      return data as MetaRow[];
    },
  });
  const summaries = catalog.data ?? [];
  const decks = deckQuery.data ?? [];
  const meta = metaQuery.data ?? [];
  const loading = catalog.isPending || deckQuery.isPending || metaQuery.isPending;
  const [copying, setCopying] = useState(false);
  const [selectedSummary, setSelectedSummary] = useState<{ id: string; title?: string } | null>(null);
  const detail = useSummaryDetail(userId, selectedSummary?.id ?? null);
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);
  const [draftInfo, setDraftInfo] = useState<{ owner: string; value: SummaryDraft | null } | null>(null);
  const [openedDraft, setOpenedDraft] = useState<{ owner: string; value: SummaryDraft | null } | null>(null);
  const localDraft = draftInfo?.owner === userId ? draftInfo?.value ?? null : null;
  const restoreDraft = openedDraft?.owner === userId ? openedDraft?.value ?? null : null;
  const refreshDraft = useCallback(() => {
    setDraftInfo(userId ? { owner: userId, value: readSummaryDraft(userId) } : null);
  }, [userId]);

  useEffect(() => {
    refreshDraft();
    function sync(event: StorageEvent) {
      if (userId && (event.key === null || event.key === summaryDraftKey(userId))) refreshDraft();
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [refreshDraft, userId]);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const filterKey = JSON.stringify([search.area, search.subject, debouncedQuery]);
  const [pagination, setPagination] = useState({ filterKey, page: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const editor = useRef<SummaryEditorHandle>(null);
  const newSummary = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const openingFromMenu = useRef(false);
  const zipInput = useRef<HTMLInputElement>(null);
  const zipButton = useRef<HTMLButtonElement>(null);
  const zipRequest = useRef<AbortController | null>(null);
  const zipContext = useRef({ userId, tab, editing, selectedSummary });
  zipContext.current = { userId, tab, editing, selectedSummary };
  const [zipStatus, setZipStatus] = useState<string | null>(null);

  useEffect(() => {
    setZipStatus(null);
    return () => {
      zipRequest.current?.abort();
      zipRequest.current = null;
    };
  }, [userId]);

  async function importZip(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !userId || zipRequest.current) return;
    if (readSummaryDraft(userId)) {
      toast.error("Salve ou descarte o rascunho atual antes de importar outro.");
      refreshDraft();
      return;
    }
    const request = new AbortController();
    zipRequest.current = request;
    setZipStatus("Abrindo o pacote do resumo…");
    try {
      const [{ importSummaryZip }, { uploadImageForOwner }] = await Promise.all([import("@/lib/summary-zip"), import("@/lib/images")]);
      const result = await importSummaryZip(file, {
        signal: request.signal,
        upload: image => uploadImageForOwner(image, userId),
        onProgress: ({ done, total }) => {
          if (!request.signal.aborted) setZipStatus(total ? `Processando imagens: ${done} de ${total}…` : "Montando o resumo…");
        },
      });
      const current = zipContext.current;
      if (request.signal.aborted || current.userId !== userId) return;
      const draft: SummaryDraft = {
        id: newSummaryDraftId(),
        fields: { title: result.title, area: search.area ?? "", subject: search.subject ?? "", content: result.content, is_public: false },
      };
      if (!writeSummaryDraft(userId, draft)) {
        if (readSummaryDraft(userId)) {
          refreshDraft();
          throw new Error("Outro rascunho foi criado durante a importação. Ele não foi substituído.");
        }
        throw new Error("O navegador não conseguiu guardar o rascunho. Libere espaço ou permita o armazenamento neste site e tente novamente.");
      }
      refreshDraft();
      if (current.tab === "resumo" && !current.editing && !current.selectedSummary) {
        opener.current = zipButton.current;
        setOpenedDraft({ owner: userId, value: draft });
        setOutlineOpen(false);
        setFullscreen(false);
        setEditing("new");
      }
      const figures = result.placed === 1 ? "1 imagem incluída" : `${result.placed} imagens incluídas`;
      if (result.missing) toast.warning(`Rascunho importado: ${figures}; ${result.missing} ${result.missing === 1 ? "pendência marcada" : "pendências marcadas"} no texto.`);
      else toast.success(`Rascunho importado: ${figures}.`);
    } catch (error) {
      if (!request.signal.aborted) toast.error(error instanceof Error ? error.message : "Não foi possível importar o resumo.");
    } finally {
      if (zipRequest.current === request) {
        zipRequest.current = null;
        setZipStatus(null);
      }
    }
  }

  function openSummary(summary: SummaryMetadata, edit = false) {
    opener.current = document.getElementById(`resumo-card-${summary.id}`);
    setSelectedSummary({ id: summary.id, title: summary.title });
    setEditing(edit ? "edit" : null);
    setFullscreen(false);
    setOutlineOpen(false);
  }

  function openNew() {
    if (zipRequest.current) return;
    opener.current = newSummary.current;
    setOpenedDraft(userId ? { owner: userId, value: readSummaryDraft(userId) } : null);
    setSelectedSummary(null);
    setEditing("new");
    setFullscreen(false);
    setOutlineOpen(false);
  }

  function discardDraft() {
    if (!userId || !localDraft || !confirm("Descartar o rascunho guardado neste navegador?")) return;
    if (!discardSummaryDraft(userId, localDraft.id)) toast.error("Não foi possível descartar o rascunho.");
    refreshDraft();
  }

  function restoreFocus() {
    const target = opener.current?.isConnected && !(opener.current instanceof HTMLButtonElement && opener.current.disabled)
      ? opener.current : newSummary.current ?? heading.current;
    target?.focus({ preventScroll: true });
  }

  function closeWorkspace() {
    if (editing && editor.current) { void editor.current.requestClose(); return; }
    if (!copying) {
      setEditing(null);
      setSelectedSummary(null);
      setFullscreen(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim().toLowerCase()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (userId && search.area && search.subject) {
      saveLastStudyTopic(userId, { area: search.area, subject: search.subject, tab });
    }
  }, [userId, search.area, search.subject, tab]);

  const setSearch = (patch: Partial<Search>) => {
    setSelectedSummary(null);
    void navigate({ search: (prev: Search) => ({ ...prev, ...patch }), replace: true });
  };

  const areas = useMemo(() => {
    const set = new Set<string>();
    meta.filter((r) => r.kind === "area").forEach((r) => set.add(r.value));
    summaries.forEach((x) => set.add(x.area));
    decks.forEach((x) => set.add(x.area));
    return [...set].sort(byName);
  }, [meta, summaries, decks]);

  const subjects = useMemo(() => {
    const set = new Set<string>();
    meta.filter((r) => r.kind === "subject" && (!search.area || r.parent === search.area)).forEach((r) => set.add(r.value));
    summaries.filter((x) => !search.area || x.area === search.area).forEach((x) => set.add(x.subject));
    decks.filter((x) => !search.area || x.area === search.area).forEach((x) => set.add(x.subject));
    return [...set].sort(byName);
  }, [meta, summaries, decks, search.area]);

  const matches = (a: string, s: string) => (!search.area || a === search.area) && (!search.subject || s === search.subject);
  const filteredSummaries = summaries.filter((x) =>
    matches(x.area, x.subject) && x.title.toLowerCase().includes(debouncedQuery));
  const pages = Math.max(1, Math.ceil(filteredSummaries.length / SUMMARY_PAGE_SIZE));
  const page = Math.min(pagination.filterKey === filterKey ? pagination.page : 0, pages - 1);
  const visibleSummaries = filteredSummaries.slice(page * SUMMARY_PAGE_SIZE, (page + 1) * SUMMARY_PAGE_SIZE);
  const excerpts = useSummaryExcerpts(userId, visibleSummaries, false, tab === "resumo");
  const visibleDecks = decks.filter((x) => matches(x.area, x.subject));
  const current = detail.data;
  const resourceError = catalog.isError || deckQuery.isError || metaQuery.isError;
  const isAuthor = !!current && current.user_id === userId;

  const publicCount = useMemo(() => {
    if (search.subject) {
      return meta.filter((r) => r.kind === "subject" && r.value === search.subject && (!search.area || r.parent === search.area)).reduce((t, r) => t + Number(r.n), 0);
    }
    if (search.area) return meta.filter((r) => r.kind === "area" && r.value === search.area).reduce((t, r) => t + Number(r.n), 0);
    return null;
  }, [meta, search.area, search.subject]);

  async function refreshSelected(id: string) {
    if (id === selectedSummary?.id) {
      await Promise.all([detail.refetch(), invalidateCatalog()]);
    } else {
      setSelectedSummary({ id });
      await invalidateCatalog();
    }
  }

  async function fork(summaryId: string) {
    if (copying) return;
    setCopying(true);
    try {
      const { data, error } = await supabase.rpc("fork_summary", { p_summary_id: summaryId });
      if (error) {
        toast.error("Não foi possível copiar o resumo.");
        return;
      }
      toast.success("Resumo copiado para a sua conta");
      if (data) await refreshSelected(data);
    } finally {
      setCopying(false);
    }
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "resumo", label: "Resumo" },
    { key: "flashcards", label: "Flashcards" },
    { key: "questoes", label: "Questões" },
  ];

  return (
    <div className="mx-auto min-w-0 max-w-5xl study-catalog space-y-5">
      <header className="border-b border-border pb-4">
        <h1 ref={heading} tabIndex={-1} className="study-title">Área de Estudo</h1>
        <p className="mt-2 text-muted-foreground">Estude o mesmo assunto com resumos, flashcards e questões.</p>
      </header>

      <Tabs
        value={tab}
        onValueChange={(value) => setSearch({ tab: tabs.find((item) => item.key === value)?.key })}
        className="min-w-0 space-y-4"
      >
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:max-w-2xl sm:gap-3" role="group" aria-label="Filtrar conteúdos por tema">
            <label className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground">
              Área
              <select className={sel} value={search.area ?? ""} onChange={(e) => setSearch({ area: e.target.value || undefined, subject: undefined })}>
                <option value="">Todas as áreas</option>
                {areas.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground">
              Assunto
              <select className={sel} value={search.subject ?? ""} onChange={(e) => setSearch({ subject: e.target.value || undefined })}>
                <option value="">Todos os assuntos</option>
                {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>

          <section className="web-only hero-wine-surface study-catalog-hero flex items-center gap-3 p-4 sm:justify-center sm:gap-10 sm:p-6">
            <StackedNotebooksHeroIllustration className="order-last w-1/3 max-w-56 sm:order-first" />
            <div className="min-w-0">
              <h2 className="study-section-title">{lastTopic ? "Retomar assunto" : "Estudar por assunto"}</h2>
              <p className="my-2 text-sm">{lastTopic ? [lastTopic.area, lastTopic.subject].join(" · ") : "Escolha uma área e um assunto para reunir seus materiais."}</p>
              <button type="button" className="btn-primary min-h-11 text-sm" onClick={() => {
                if (lastTopic) setSearch(lastTopic);
                const list = document.getElementById("study-tabs");
                list?.scrollIntoView({ block: "center" });
                requestAnimationFrame(() => list?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
              }}>{lastTopic ? "Continuar" : "Ver conteúdos"}</button>
            </div>
          </section>
            <TabsList id="study-tabs" aria-label="Conteúdos de estudo" className="grid w-full grid-cols-3 overflow-visible sm:flex">
              {tabs.map((item) => (
                <TabsTrigger key={item.key} value={item.key} className="min-w-0 px-2 sm:px-4">
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>

        {loading && !editing && (
          <p role="status" className="status-panel">
            Carregando conteúdos…
          </p>
        )}

        {resourceError && (
          <div role="alert" className="status-panel">
            Não foi possível carregar todos os conteúdos.
            <Button variant="outline" className="ms-2" onClick={() => {
              if (catalog.isError) void catalog.refetch();
              if (deckQuery.isError) void deckQuery.refetch();
              if (metaQuery.isError) void metaQuery.refetch();
            }}>Tentar novamente</Button>
          </div>
        )}

      {tab === "resumo" && (
        <TabsContent value="resumo" className="min-w-0 space-y-3">
          <h2 className="study-section-title">Resumos</h2>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <label className="block w-full max-w-sm text-sm text-muted-foreground">
              Buscar resumo
              <input className={`${sel} mt-1 block`} placeholder="Buscar resumo por título…"
                value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input ref={zipInput} type="file" hidden accept=".zip,application/zip"
                onChange={event => { void importZip(event); }} />
              <Button ref={zipButton} type="button" variant="outline" className="min-h-11"
                disabled={!userId || !!zipStatus || !!localDraft}
                aria-describedby="summary-zip-help"
                onClick={() => zipInput.current?.click()}>
                <FileArchive aria-hidden="true" /> Importar resumo (.zip)
              </Button>
              <Button ref={newSummary} className="min-h-11" disabled={!!zipStatus} onClick={openNew}>
                {localDraft ? "Continuar rascunho" : "+ Novo resumo"}
              </Button>
            </div>
          </div>
          <p id="summary-zip-help" className="text-xs text-muted-foreground">
            {localDraft ? "Salve ou descarte o rascunho atual para importar outro."
              : <>ZIP de até 40 MB com <code>resumo.html</code> e a pasta <code>imagens/</code>. Aceita até 250 imagens e abre como rascunho privado.</>}
          </p>
          {zipStatus && <p role="status" className="status-panel">{zipStatus}</p>}
          {localDraft && (
            <section aria-label="Rascunho neste navegador" className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium">{localDraft.fields.title.trim() || "Resumo sem título"}</p>
                <p className="text-xs text-muted-foreground">Rascunho guardado só neste navegador.</p>
              </div>
              <Button type="button" variant="ghost" className="min-h-10" onClick={discardDraft}>Descartar rascunho</Button>
            </section>
          )}
                  {excerpts.isError && (
                    <div role="alert" className="status-panel">
                      Não foi possível carregar as prévias dos resumos.
                      <Button variant="outline" className="ms-2" onClick={() => void excerpts.refetch()}>Tentar novamente</Button>
                    </div>
                  )}
                  {catalog.isPending || (catalog.isError && !catalog.data) ? null : visibleSummaries.length ? (
                      <ul
                        className="divide-y divide-border border-y border-border"
                        aria-label="Resumos encontrados"
                      >
                        {visibleSummaries.map((summary) => (
                          <li key={summary.id} className="flex min-w-0 items-start gap-1 py-1">
                            <SummaryRow
                              summary={summary}
                              own={summary.user_id === userId}
                              excerpt={excerpts.data?.[summary.id]}
                              onOpen={() => openSummary(summary)}
                            />
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-11 shrink-0"
                                  aria-label={`Ações para ${summary.title}`}
                                  title="Ações do resumo"
                                >
                                  <Ellipsis />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" onCloseAutoFocus={event => {
                                if (openingFromMenu.current) { event.preventDefault(); openingFromMenu.current = false; }
                              }}>
                                <DropdownMenuItem onSelect={() => { openingFromMenu.current = true; openSummary(summary); }}>
                                  Abrir resumo
                                </DropdownMenuItem>
                                {summary.user_id === userId ? (
                                  <DropdownMenuItem
                                    onSelect={() => {
                                      openingFromMenu.current = true;
                                      openSummary(summary, true);
                                    }}
                                  >
                                    Editar resumo
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem
                                    disabled={copying}
                                    onSelect={() => {
                                      opener.current = document.getElementById(`resumo-card-${summary.id}`);
                                      setFullscreen(false);
                                      setOutlineOpen(false);
                                      void fork(summary.id);
                                    }}
                                  >
                                    Copiar para minha conta
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </li>
                      ))}
                    </ul>
                  ) : (
                      <p className="status-panel">
                        Nenhum resumo salvo para este filtro ainda. {localDraft ? "Você pode retomar o rascunho acima." : "Crie o primeiro em “+ Novo resumo”."}
                    </p>
                  )}
                  {pages > 1 && (
                    <nav className="flex flex-wrap items-center justify-between gap-2" aria-label="Paginação de resumos">
                      <Button variant="outline" className="min-h-10" disabled={page === 0} onClick={() => setPagination({ filterKey, page: page - 1 })}>Anterior</Button>
                      <span className="text-sm text-muted-foreground">Página {page + 1}</span>
                      <Button variant="outline" className="min-h-10" disabled={page + 1 >= pages} onClick={() => setPagination({ filterKey, page: page + 1 })}>Próxima</Button>
                    </nav>
                  )}
        </TabsContent>
      )}

      {!deckQuery.isPending && !deckQuery.isError && tab === "flashcards" && (
          <TabsContent value="flashcards" className="min-w-0 space-y-3">
            <h2 className="study-section-title">Baralhos do tema</h2>
            {visibleDecks.length === 0 ? (
            <div className="space-y-3 border-t border-border py-4 text-sm text-muted-foreground">
              <p>Você ainda não tem baralhos {search.subject ? `de ${search.subject}` : search.area ? `de ${search.area}` : ""}.</p>
              <Link to="/flashcards/novo" className="chip inline-flex min-h-10 items-center">Criar baralho</Link>
            </div>
          ) : (
            visibleDecks.map((d) => (
              <div key={d.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-border py-3">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{d.name}</p>
                  <p className="text-xs text-muted-foreground">{d.area} · {d.subject}</p>
                  {d.description && <p className="mt-1 text-sm text-muted-foreground">{d.description}</p>}
                </div>
                <div className="flex min-w-0 flex-wrap gap-2">
                  <Link to="/flashcards/$deckId" params={{ deckId: d.id }} className="chip inline-flex min-h-10 items-center">Abrir</Link>
                  <Link to="/flashcards/estudar/$deckId" params={{ deckId: d.id }} className="btn-primary inline-flex min-h-10 items-center">Iniciar estudo</Link>
                </div>
              </div>
            ))
          )}
          </TabsContent>
        )}

      {!metaQuery.isPending && !metaQuery.isError && tab === "questoes" && (
          <TabsContent value="questoes" className="min-w-0 space-y-3">
          <h2 className="study-section-title">Questões do tema</h2>
          <p className="text-muted-foreground">
            {publicCount !== null
              ? `${publicCount.toLocaleString("pt-BR")} questões no Banco Público para este filtro.`
              : "Escolha uma área ou assunto para abrir as questões correspondentes."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/banco-publico"
              search={{ area: search.area ? [search.area] : [], subject: search.subject ? [search.subject] : [] }}
              className="btn-primary inline-flex min-h-10 items-center"
            >
              Abrir no Banco Público
            </Link>
            <Link to="/" className="chip inline-flex min-h-10 items-center">Abrir Meu Banco</Link>
          </div>
          </TabsContent>
        )}
      </Tabs>
      <SummaryWorkspace
        open={tab === "resumo" && !!(editing || selectedSummary)}
        title={editing === "new" ? restoreDraft ? "Rascunho de resumo" : "Novo resumo" : editing ? "Editar resumo" : current?.title ?? selectedSummary?.title ?? "Resumo"}
        fullscreen={fullscreen}
        outlineOpen={outlineOpen}
        onOutlineChange={setOutlineOpen}
        wide={!!editing}
        reading={!editing}
        onFullscreenChange={setFullscreen}
        onClose={closeWorkspace}
        onRestoreFocus={restoreFocus}
        actions={!editing && current && (isAuthor ? (
          <Button type="button" variant="ghost" className="min-h-11" onClick={() => setEditing("edit")}>Editar</Button>
        ) : (
          <Button type="button" variant="ghost" className="min-h-11" disabled={copying} aria-label="Copiar para minha conta"
            onClick={() => void fork(current.id)}>{copying ? "Copiando…" : "Copiar"}</Button>
        ))}
      >
        {editing !== "new" && !current && selectedSummary ? (
          detail.isError ? (
            <div role="alert" className="status-panel">
              Não foi possível abrir o resumo.
              <Button variant="outline" className="ms-2" onClick={() => void detail.refetch()}>Tentar novamente</Button>
            </div>
          ) : <p role="status" className="status-panel">Carregando resumo…</p>
        ) : editing ? (
          <SummaryEditor
            key={editing === "edit" ? current?.id : `new:${userId ?? ""}:${restoreDraft?.id ?? ""}`}
            ref={editor}
            fullWidth={fullscreen}
            onShowOutline={() => setOutlineOpen(true)}
            summary={editing === "edit" ? current ?? null : null}
            draftOwner={editing === "new" ? userId ?? undefined : undefined}
            localDraft={editing === "new" ? restoreDraft : null}
            defaultArea={search.area}
            defaultSubject={search.subject}
            onCancel={() => {
              setSelectedSummary(null);
              setEditing(null);
              setFullscreen(false);
              refreshDraft();
              if (editing === "edit") void invalidateCatalog();
            }}
            onSaved={async (id) => { await refreshSelected(id); refreshDraft(); setEditing(null); }}
            onDeleted={async () => {
              opener.current = newSummary.current;
              setSelectedSummary(null);
              setEditing(null);
              setFullscreen(false);
              await invalidateCatalog();
            }}
          />
        ) : current && (
          <article className={`min-w-0 space-y-5 ${fullscreen ? "" : "mx-auto max-w-3xl"}`}>
            <header className="space-y-3 border-b border-border pb-5">
              <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-5xl">{current.title}</h2>
              <SummaryBadges summary={current} />
            </header>
            <SummaryReader content={current.content} fullWidth={fullscreen} />
          </article>
        )}
      </SummaryWorkspace>
    </div>
  );
}
