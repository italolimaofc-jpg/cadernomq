import { isNativeShell } from "@/lib/platform";
import { ShareToGroupButton } from "@/components/ShareToGroupButton";
import { StudyKitShelf } from "@/components/StudyKits";
import { StudyIconBadge, StudyIconPicker, useStudyIcons } from "@/components/StudyIconPicker";
import type { StudyIconId, StudyCatalogIconTarget } from "@/lib/study-icons";
import { UNLINKED_LABEL } from "@/lib/study-material-link";
import {
  legacyPublicStudySubject,
  legacyPublicTopicMatches,
  relatedPublicTopics,
} from "@/lib/public-taxonomy";
import { readLastStudyTopic, saveLastStudyTopic, isScheduledCardDue } from "@/lib/dashboard-today";
import { getRouteApi, Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import {
  Pencil,
  ArrowLeft,
  ChevronRight,
  Ellipsis,
  FileArchive,
  FileText,
  MessageSquare,
  Users,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/store";
import { SummaryCommentsPanel, type CommentJump } from "@/components/SummaryComments";
import { useSummaryComments, type SummaryComment } from "@/lib/summary-comments";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StudyTopicQuestions } from "@/components/StudyTopicQuestions";
import {
  countDeckCards,
  groupStudyMaterials,
  studySlug,
  type StudyTab as Tab,
} from "@/lib/study-navigation";
import {
  SUMMARY_PAGE_SIZE,
  useInvalidateSummaryCatalog,
  useSummaryCatalog,
  useSummaryDetail,
  useSummaryExcerpts,
  type SummaryMetadata,
} from "@/lib/summary-catalog";
import {
  discardSummaryDraft,
  newSummaryDraftId,
  readSummaryDraft,
  summaryDraftKey,
  writeSummaryDraft,
  type SummaryDraft,
} from "@/lib/summary-draft";

import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { useTaxonomyV2 } from "@/lib/use-taxonomy-v2";
import { taxonomyIndex } from "@/lib/canonical-taxonomy";
const studyRoute = getRouteApi("/area-estudo");
type Deck = { id: string; name: string; description: string | null; area: string; subject: string };
type Location = { areaSlug?: string; subjectSlug?: string };

const sel = "field text-sm";
const NO_COMMENTS: SummaryComment[] = [];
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
        <span className="line-clamp-2 break-words text-sm text-muted-foreground">
          {excerpt === "" ? "Sem prévia de texto." : (excerpt ?? " ")}
        </span>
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

export function StudyCatalog(props: Location) {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  return (
    <StudyCatalogView
      key={JSON.stringify([userId, props.areaSlug, props.subjectSlug])}
      userId={userId}
      {...props}
    />
  );
}

function StudyCatalogView({ userId, areaSlug, subjectSlug }: Location & { userId: string | null }) {
  const {
    tab: selectedTab,
    bank,
    studyKit,
    kitView,
    kitTopic,
    novoResumo,
  } = studyRoute.useSearch();
  const insideKit = !areaSlug && !!userId && !!studyKit;
  const locationHash = useLocation({ select: (location) => location.hash });
  const showKits = !areaSlug && !!userId && (insideKit || locationHash === "kits-de-estudo");
  const navigate = useNavigate();
  const [previousTopic] = useState(() => readLastStudyTopic(userId ?? undefined));
  const sources = useStudyMaterialCatalog();
  const taxonomy = useTaxonomyV2(Boolean(userId));
  const taxonomyLookup = useMemo(() => taxonomy.data ? taxonomyIndex(taxonomy.data) : null, [taxonomy.data]);
  const [term, setTerm] = useState("");
  const [mine, setMine] = useState(true);
  const [compact, setCompact] = useState(false);

  const catalog = useSummaryCatalog(userId, true);
  const invalidateCatalog = useInvalidateSummaryCatalog(userId);
  const deckQuery = useQuery({
    queryKey: ["study-decks", userId],
    enabled: !!userId,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const decks: Deck[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase
          .from("flashcard_decks")
          .select("id,name,description,area,subject")
          .eq("user_id", userId!)
          .order("name")
          .order("id")
          .range(offset, offset + 499)
          .abortSignal(signal);
        if (error) throw error;
        decks.push(...data);
        if (data.length < 500) return decks;
      }
    },
  });
  const cardsQuery = useQuery({
    queryKey: ["study-card-metadata", userId],
    enabled: !!userId,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const cards: { deck_id: string; next_due: string | null }[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase
          .from("flashcards")
          .select("deck_id,next_due")
          .eq("user_id", userId!)
          .order("id")
          .range(offset, offset + 499)
          .abortSignal(signal);
        if (error) throw error;
        cards.push(...data);
        if (data.length < 500) return cards;
      }
    },
  });
  const cardCounts = useMemo(() => countDeckCards(cardsQuery.data ?? []), [cardsQuery.data]);
  const decks = useMemo(
    () =>
      (deckQuery.data ?? []).map((deck) => ({
        ...deck,
        cardCount: cardCounts.get(deck.id) ?? 0,
      })),
    [deckQuery.data, cardCounts],
  );
  const summaries = catalog.data ?? [];
  const loading =
    sources.pending || catalog.isPending || deckQuery.isPending || cardsQuery.isPending;
  const resourceError =
    sources.partial || catalog.isError || deckQuery.isError || cardsQuery.isError;
  const areas = useMemo(
    () =>
      groupStudyMaterials(catalog.data ?? [], decks, {
        publicTopics: sources.publicTopics,
        privateTopics: sources.privateTopics,
      }),
    [catalog.data, decks, sources.publicTopics, sources.privateTopics],
  );
  const canonicalArea = taxonomy.data?.areas.find(a => a.id === areaSlug || a.slug === areaSlug);
  const activeArea = areas.find((row) => studySlug(row.name) === areaSlug)
    ?? (canonicalArea && areas.find(row => row.name === canonicalArea.nome));
  const canonicalSubject =
    activeArea && subjectSlug
      ? legacyPublicStudySubject(
          activeArea.name,
          subjectSlug,
          studySlug,
          activeArea.subjects.filter((s) => s.publicCount).map((s) => s.name),
        )
      : undefined;
  const areaId = taxonomy.data?.areas.find(a => a.nome === activeArea?.name)?.id;
  const stableSubject = taxonomy.data?.assuntos.find(s => s.area_id === areaId && (s.id === subjectSlug || s.slug === subjectSlug));
  const activeSubject =
    activeArea?.subjects.find((row) => studySlug(row.name) === subjectSlug) ??
    (stableSubject && activeArea?.subjects.find(row => row.name === stableSubject.nome)) ??
    (canonicalSubject
      ? activeArea?.subjects.find(
          (row) => row.name === canonicalSubject && Boolean(row.publicCount),
        )
      : undefined);
  const historicalDestinations = useMemo(() => {
    if (!taxonomyLookup || !areaSlug || !subjectSlug) return [];
    if (activeArea && activeSubject) {
      const review = taxonomyLookup.review({ area: activeArea.name, subject: activeSubject.name });
      if (review.kind !== "legacy") return [];
    }
    return taxonomyLookup.navigation(areaSlug, subjectSlug, studySlug);
  }, [taxonomyLookup, areaSlug, subjectSlug, activeArea, activeSubject]);
  const tabKey = JSON.stringify(["caderno.study.tab", userId, areaSlug, subjectSlug]);
  const remembered = useMemo(() => {
    try {
      const stored = localStorage.getItem(tabKey);
      if (stored === "resumo" || stored === "questoes" || stored === "flashcards") return stored;
    } catch {
      /* optional */
    }
    return undefined;
  }, [tabKey]);
  const previous =
    remembered ??
    (previousTopic?.area === activeArea?.name && previousTopic?.subject === activeSubject?.name
      ? previousTopic?.tab
      : undefined);
  // Public question filters resolve both canonical and remaining legacy labels; local materials retain their classification.
  const relatedNames =
    activeArea && activeSubject ? relatedPublicTopics(activeArea.name, [activeSubject.name]) : [];
  const publicTopicCount =
    activeArea?.subjects
      .filter((s) => relatedNames.includes(s.name))
      .reduce((n, s) => n + (s.publicCount ?? 0), 0) ?? 0;
  const questions = publicTopicCount + (activeSubject?.privateCount ?? 0);
  const available = {
    resumo: activeSubject?.summaries,
    flashcards: activeSubject?.flashcards,
    questoes: questions,
  };
  const tab =
    selectedTab ??
    (previous && available[previous]
      ? previous
      : available.resumo
        ? "resumo"
        : available.flashcards
          ? "flashcards"
          : "questoes");
  const normalize = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const areaLookup = new Map(areas.map((a) => [a.name, a]));
  const visibleRows = (areaSlug ? (activeArea?.subjects ?? []) : areas).filter((row) => {
    const own = (v: typeof row) => !!(v.summaries || v.flashcards || v.privateCount);
    if (mine && !own(row)) return false;
    return (
      normalize(row.name).includes(normalize(term)) ||
      Boolean(
        activeArea &&
        row.publicCount &&
        legacyPublicTopicMatches(activeArea.name, row.name, normalize(term), normalize),
      ) ||
      (!areaSlug &&
        areaLookup
          .get(row.name)
          ?.subjects.some(
            (s) =>
              (!mine || own(s)) &&
              (normalize(s.name).includes(normalize(term)) ||
                Boolean(
                  s.publicCount &&
                  legacyPublicTopicMatches(row.name, s.name, normalize(term), normalize),
                )),
          ))
    );
  });
  const iconPrefs = useStudyIcons(userId);
  const [iconTarget, setIconTarget] = useState<StudyCatalogIconTarget | null>(null);
  const iconOpener = useRef<HTMLButtonElement | null>(null);
  const headingIcon: StudyCatalogIconTarget | null = activeArea
    ? {
        area: activeArea.name,
        ...(activeSubject ? { subject: activeSubject.name } : {}),
      }
    : null;

  function editIcon(target: StudyCatalogIconTarget, opener: HTMLButtonElement) {
    iconOpener.current = opener;
    setIconTarget(target);
  }

  function closeIcon() {
    setIconTarget(null);
    requestAnimationFrame(() => iconOpener.current?.focus({ preventScroll: true }));
  }

  const search = { area: activeArea?.name, subject: activeSubject?.name };
  const validTopic = !!activeArea && !!activeSubject;
  const visibleDecks =
    activeArea && activeSubject
      ? decks.filter((deck) => deck.area === activeArea.name && deck.subject === activeSubject.name)
      : [];
  const lastTopicExists =
    previousTopic &&
    areas.some(
      (row) =>
        row.name === previousTopic.area &&
        row.subjects.some((subject) => subject.name === previousTopic.subject),
    );
  const [selectedSummary, setSelectedSummary] = useState<{ id: string; title?: string } | null>(
    null,
  );
  const detail = useSummaryDetail(userId, selectedSummary?.id ?? null, false, true);
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);
  const [draftInfo, setDraftInfo] = useState<{ owner: string; value: SummaryDraft | null } | null>(
    null,
  );
  const [openedDraft, setOpenedDraft] = useState<{
    owner: string;
    value: SummaryDraft | null;
  } | null>(null);
  const localDraft = draftInfo?.owner === userId ? (draftInfo?.value ?? null) : null;
  const restoreDraft = openedDraft?.owner === userId ? (openedDraft?.value ?? null) : null;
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
      const [{ importSummaryZip }, { uploadImageForOwner }] = await Promise.all([
        import("@/lib/summary-zip"),
        import("@/lib/images"),
      ]);
      const result = await importSummaryZip(file, {
        signal: request.signal,
        upload: (image) => uploadImageForOwner(image, userId),
        onProgress: ({ done, total }) => {
          if (!request.signal.aborted)
            setZipStatus(
              total ? `Processando imagens: ${done} de ${total}…` : "Montando o resumo…",
            );
        },
      });
      const current = zipContext.current;
      if (request.signal.aborted || current.userId !== userId) return;
      const draft: SummaryDraft = {
        id: newSummaryDraftId(),
        fields: {
          title: result.title,
          area: search.area === UNLINKED_LABEL ? "" : (search.area ?? ""),
          subject: search.area === UNLINKED_LABEL ? "" : (search.subject ?? ""),
          content: result.content,
          is_public: false,
        },
      };
      if (!writeSummaryDraft(userId, draft)) {
        if (readSummaryDraft(userId)) {
          refreshDraft();
          throw new Error(
            "Outro rascunho foi criado durante a importação. Ele não foi substituído.",
          );
        }
        throw new Error(
          "O navegador não conseguiu guardar o rascunho. Libere espaço ou permita o armazenamento neste site e tente novamente.",
        );
      }
      refreshDraft();
      if (current.tab === "resumo" && !current.editing && !current.selectedSummary) {
        opener.current = zipButton.current;
        setOpenedDraft({ owner: userId, value: draft });
        setOutlineOpen(false);
        setFullscreen(false);
        setEditing("new");
      }
      const figures =
        result.placed === 1 ? "1 imagem incluída" : `${result.placed} imagens incluídas`;
      if (result.missing)
        toast.warning(
          `Rascunho importado: ${figures}; ${result.missing} ${result.missing === 1 ? "pendência marcada" : "pendências marcadas"} no texto.`,
        );
      else toast.success(`Rascunho importado: ${figures}.`);
    } catch (error) {
      if (!request.signal.aborted)
        toast.error(error instanceof Error ? error.message : "Não foi possível importar o resumo.");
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

  // One-click shortcut from the web navigation. Preserve existing drafts and
  // consume the request so closing the editor does not reopen it.
  useEffect(() => {
    if (!novoResumo || !userId || areaSlug || insideKit || zipStatus) return;
    if (!editing && !selectedSummary) {
      opener.current = newSummary.current;
      setOpenedDraft({ owner: userId, value: readSummaryDraft(userId) });
      setSelectedSummary(null);
      setEditing("new");
      setFullscreen(false);
      setOutlineOpen(false);
    }
    void navigate({
      to: "/area-estudo",
      search: { tab: "resumo" },
      replace: true,
      resetScroll: false,
    });
  }, [novoResumo, userId, areaSlug, insideKit, zipStatus, editing, selectedSummary, navigate]);

  function discardDraft() {
    if (!userId || !localDraft || !confirm("Descartar o rascunho guardado neste navegador?"))
      return;
    if (!discardSummaryDraft(userId, localDraft.id))
      toast.error("Não foi possível descartar o rascunho.");
    refreshDraft();
  }

  function restoreFocus() {
    const target =
      opener.current?.isConnected &&
      !(opener.current instanceof HTMLButtonElement && opener.current.disabled)
        ? opener.current
        : (newSummary.current ?? heading.current);
    target?.focus({ preventScroll: true });
  }

  function closeWorkspace() {
    if (editing && editor.current) {
      void editor.current.requestClose();
      return;
    }
    setEditing(null);
    setSelectedSummary(null);
    setFullscreen(false);
  }

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim().toLowerCase()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!loading && userId && search.area && search.subject) {
      try {
        localStorage.setItem(tabKey, tab);
      } catch {
        /* optional */
      }
      saveLastStudyTopic(userId, { area: search.area, subject: search.subject, tab });
    }
  }, [tabKey, loading, userId, search.area, search.subject, tab]);

  const filteredSummaries = validTopic
    ? summaries.filter(
        (row) =>
          row.area === search.area &&
          row.subject === search.subject &&
          row.title.toLowerCase().includes(debouncedQuery),
      )
    : [];
  const pages = Math.max(1, Math.ceil(filteredSummaries.length / SUMMARY_PAGE_SIZE));
  const page = Math.min(pagination.filterKey === filterKey ? pagination.page : 0, pages - 1);
  const visibleSummaries = filteredSummaries.slice(
    page * SUMMARY_PAGE_SIZE,
    (page + 1) * SUMMARY_PAGE_SIZE,
  );
  const excerpts = useSummaryExcerpts(
    userId,
    visibleSummaries,
    false,
    tab === "resumo" && validTopic,
  );
  const current = detail.data;
  const canAnnotate =
    !editing &&
    current?.user_id === userId &&
    !!current?.id &&
    !!userId &&
    (insideKit || tab === "resumo");
  const commentsId = canAnnotate ? current.id : null;
  const {
    query: commentsQuery,
    create: createComment,
    edit: editComment,
    remove: removeComment,
  } = useSummaryComments(userId, commentsId);
  const notes = commentsId ? (commentsQuery.data ?? NO_COMMENTS) : NO_COMMENTS;
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [activeComment, setActiveComment] = useState<string | null>(null);
  const [jumpComment, setJumpComment] = useState<CommentJump | null>(null);
  const [resolvedComments, setResolvedComments] = useState<string[] | null>(null);
  useEffect(() => {
    setCommentsOpen(false);
    setActiveComment(null);
    setJumpComment(null);
    setResolvedComments(null);
  }, [commentsId]);
  const onResolvedComments = useCallback(
    (ids: string[]) =>
      setResolvedComments((old) =>
        old?.length === ids.length && old.every((id, i) => id === ids[i]) ? old : ids,
      ),
    [],
  );
  const openComment = (id: string) => {
    setOutlineOpen(false);
    setActiveComment(id);
    setCommentsOpen(true);
  };
  const jumpToComment = (id: string) => {
    setActiveComment(id);
    if (window.matchMedia("(max-width: 1023px)").matches) setCommentsOpen(false);
    setJumpComment((old) => ({ id, request: (old?.request ?? 0) + 1 }));
  };

  async function refreshSelected(id: string) {
    if (id === selectedSummary?.id) {
      await Promise.all([detail.refetch(), invalidateCatalog()]);
    } else {
      setSelectedSummary({ id });
      await invalidateCatalog();
    }
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "resumo", label: "Resumos" },
    { key: "flashcards", label: "Flashcards" },
    { key: "questoes", label: "Questões" },
  ];

  const summaryActions = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={zipInput}
          type="file"
          hidden
          accept=".zip,application/zip"
          onChange={(event) => {
            void importZip(event);
          }}
        />
        <Button
          ref={zipButton}
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={!userId || !!zipStatus || !!localDraft}
          aria-describedby="summary-zip-help"
          onClick={() => zipInput.current?.click()}
        >
          <FileArchive aria-hidden="true" /> Importar resumo (.zip)
        </Button>
        <Button
          ref={newSummary}
          variant={!areaSlug ? "outline" : "default"}
          className="min-h-11"
          disabled={!!zipStatus}
          onClick={openNew}
        >
          {localDraft
            ? "Continuar rascunho"
            : !areaSlug && !areas.length
              ? "Criar primeiro resumo"
              : "Novo resumo"}
        </Button>
      </div>
      <p id="summary-zip-help" className="text-xs text-muted-foreground">
        {localDraft ? (
          "Salve ou descarte o rascunho atual para importar outro."
        ) : (
          <>
            ZIP de até 40 MB com <code>resumo.html</code> e a pasta <code>imagens/</code>. Aceita
            até 250 imagens e abre como rascunho privado.
          </>
        )}
      </p>
      {zipStatus && (
        <p role="status" className="status-panel">
          {zipStatus}
        </p>
      )}
      {localDraft && (
        <section
          aria-label="Rascunho neste navegador"
          className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-3"
        >
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">
              {localDraft.fields.title.trim() || "Resumo sem título"}
            </p>
            <p className="text-xs text-muted-foreground">Rascunho guardado só neste navegador.</p>
          </div>
          <Button type="button" variant="ghost" className="min-h-10" onClick={discardDraft}>
            Descartar rascunho
          </Button>
        </section>
      )}
    </>
  );

  const gallery = (
    <>
      {areaSlug && (
        <>
          <StudyBack areaSlug={activeArea && subjectSlug ? areaSlug : undefined} />
          <nav aria-label="Localização" className="text-sm text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-1">
              <li>
                <Link
                  to="/area-estudo"
                  className="inline-flex min-h-11 items-center hover:underline"
                >
                  Área de Estudo
                </Link>
              </li>
              {activeArea && (
                <li className="flex min-w-0 items-center gap-1">
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                  {subjectSlug ? (
                    <Link
                      to="/area-estudo/$area"
                      params={{ area: areaSlug }}
                      className="inline-flex min-h-11 min-w-0 items-center break-words hover:underline"
                    >
                      {activeArea.name}
                    </Link>
                  ) : (
                    <span aria-current="page" className="min-w-0 break-words">
                      {activeArea.name}
                    </span>
                  )}
                </li>
              )}
              {activeSubject && (
                <li aria-current="page" className="flex min-w-0 items-center gap-1">
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                  <span className="min-w-0 break-words">{activeSubject.name}</span>
                </li>
              )}
            </ol>
          </nav>
        </>
      )}
      <header className={!areaSlug && !isNativeShell ? "editorial-page-heading editorial-study-heading" : "border-b border-border pb-4"}>
        <div className="editorial-page-copy">
        {!areaSlug && !isNativeShell && <p className="editorial-kicker">Biblioteca / Estudo por assunto</p>}
        <div className="flex min-w-0 items-center gap-2">
          {headingIcon && (
            <StudyIconControl
              target={headingIcon}
              icon={iconPrefs.resolve(headingIcon)}
              onEdit={userId ? editIcon : undefined}
            />
          )}
          <h1 ref={heading} tabIndex={-1} className="study-title min-w-0 break-words">
            {activeSubject?.name ?? activeArea?.name ?? "Área de Estudos"}
          </h1>
        </div>
        {!areaSlug && (
          <p className="mt-2 text-muted-foreground">
            Estude o mesmo assunto com resumos, flashcards e questões.
          </p>
        )}
        </div>
        {!areaSlug && !isNativeShell && <img src="/editorial/a2/resumo.svg" className="editorial-page-art" width={160} height={160} alt="" />}
      </header>

      {!areaSlug && (
        <>
          <nav
            aria-label="Atalhos da Área de Estudo"
            className="flex flex-wrap justify-between gap-2"
          >
            <Link to="/flashcards/novo" className="btn-primary">
              + Novo baralho
            </Link>
            <Button asChild variant="ghost" className="min-h-11">
              <Link to="/comunidade">
                <Users aria-hidden="true" /> Comunidade
              </Link>
            </Button>
          </nav>
          <div
            role="group"
            aria-label="Seções da Área de Estudo"
            className="dashboard-section-tabs"
          >
            <button
              type="button"
              className="study-toggle"
              aria-pressed={!showKits}
              onClick={() =>
                void navigate({
                  to: "/area-estudo",
                  search: {},
                  hash: "",
                  resetScroll: false,
                  hashScrollIntoView: false,
                })
              }
            >
              Conteúdos por assunto
            </button>
            <button
              type="button"
              className="study-toggle"
              aria-pressed={showKits}
              disabled={!userId}
              onClick={() =>
                void navigate({
                  to: "/area-estudo",
                  search: {},
                  hash: "kits-de-estudo",
                  resetScroll: false,
                  hashScrollIntoView: false,
                })
              }
            >
              Kits de estudo
            </button>
          </div>
        </>
      )}
      <div hidden={showKits} className="space-y-5">
        {!areaSlug && lastTopicExists && (
          <section className="web-only paper-card study-catalog-hero flex items-center gap-3 p-4 sm:justify-center sm:gap-10 sm:p-6">
            <img
              src="/editorial/a2/espiral.svg"
              width={180}
              height={180}
              alt=""
              className="order-last select-none object-contain sm:order-first"
            />
            <div className="min-w-0">
              <h2 className="study-section-title">
                {lastTopicExists ? "Retomar assunto" : "Estudar por assunto"}
              </h2>
              <p className="my-2 text-sm">
                {lastTopicExists
                  ? [previousTopic.area, previousTopic.subject].join(" · ")
                  : "Escolha uma área e um assunto para reunir seus materiais."}
              </p>
              {lastTopicExists && (
                <Button asChild className="min-h-11">
                  <Link
                    to="/area-estudo/$area/$assunto"
                    params={{
                      area: studySlug(previousTopic.area),
                      assunto: studySlug(previousTopic.subject),
                    }}
                    search={{ tab: previousTopic.tab }}
                  >
                    Continuar
                  </Link>
                </Button>
              )}
            </div>
          </section>
        )}

        {loading &&
          userId &&
          (!areas.length ? <StudySkeleton /> : <p role="status">Atualizando conteúdos…</p>)}
        {resourceError && (
          <div role="alert" className="status-panel space-y-3">
            <p>Não foi possível carregar todos os conteúdos.</p>
            <Button
              variant="outline"
              onClick={() => {
                sources.retry();
                if (catalog.isError) void catalog.refetch();
                if (deckQuery.isError) void deckQuery.refetch();
                if (cardsQuery.isError) void cardsQuery.refetch();
              }}
            >
              Tentar novamente
            </Button>
          </div>
        )}
        {!loading &&
          !resourceError &&
          areaSlug &&
          (!activeArea || (subjectSlug && !activeSubject)) && (
            <section className="status-panel space-y-3">
              <p>
                {!activeArea
                  ? "Área não encontrada nos seus materiais."
                  : "Assunto não encontrado nesta área."}
              </p>
            </section>
          )}
        {historicalDestinations.length > 0 && (
          <section className="status-panel space-y-3" aria-label="Destinos históricos do assunto">
            <p className="text-sm">Este rótulo histórico tem possíveis destinos no catálogo atual. Os vínculos existentes foram preservados; escolha um assunto para consultar.</p>
            <ul className="flex flex-wrap gap-2">
              {historicalDestinations.map((destination) => (
                <li key={destination.id}>
                  <Link className="chip" to="/area-estudo/$area/$assunto" params={{ area: studySlug(destination.area), assunto: studySlug(destination.subject) }}>
                    {destination.area} · {destination.subject}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!areaSlug && (
          <div className="editorial-study-sections">
            <Link to="/area-estudo" hash="materiais-estudo" className="editorial-material-entry">
              <img src={isNativeShell ? "/editorial/ilustracao-caderno-aberto.png" : "/editorial/a2/resumo.svg"} width={64} height={64} alt="" />
              <span>Resumos</span>
            </Link>
            <Link to="/flashcards" className="editorial-material-entry">
              <img src={isNativeShell ? "/editorial/ilustracao-flashcards.png" : "/editorial/a2/baralho.svg"} width={64} height={64} alt="" />
              <span>Flashcards</span>
              {cardsQuery.data && (
                <small>
                  {cardsQuery.data.filter((item) => isScheduledCardDue(item.next_due)).length}{" "}
                  pendentes
                </small>
              )}
            </Link>
            <Link to="/area-estudo" hash="kits-de-estudo" className="editorial-material-entry">
              <img src={isNativeShell ? "/editorial/ilustracao-caderno-aberto.png" : "/editorial/a2/comunidade.svg"} width={64} height={64} alt="" />
              <span>Kits</span>
            </Link>
          </div>
        )}
        {!areaSlug && <h2 className="study-section-title">Minhas áreas</h2>}
        {!subjectSlug && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-0 grow">
              Buscar área ou assunto
              <input
                className="field"
                type="search"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                checked={mine}
                onChange={(e) => setMine(e.target.checked)}
              />
              Somente meus materiais
            </label>
            <Button variant="outline" aria-pressed={compact} onClick={() => setCompact(!compact)}>
              Lista compacta
            </Button>
            <span role="status">
              {loading ? "Atualizando…" : visibleRows.length + " resultados"}
            </span>
            {(!visibleRows.length ||
              !areas.some((a) => a.privateCount || a.summaries || a.flashcards)) && (
              <Link className="underline" to="/banco-publico">
                Explorar Banco Público
              </Link>
            )}
          </div>
        )}
        {(!loading || !!sources.publicTopics?.length || !!sources.privateTopics?.length) &&
          !subjectSlug &&
          (!areaSlug || activeArea) && (
            <ul
              aria-label={areaSlug ? "Assuntos" : "Áreas"}
              className={
                compact
                  ? "grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  : "grid gap-1"
              }
            >
              {visibleRows.map((row) => {
                const target =
                  activeArea && areaSlug
                    ? { area: activeArea.name, subject: row.name }
                    : { area: row.name };
                const contents = (
                  <MaterialCardContent
                    name={row.name}
                    counts={[
                      sources.publicTopics ? (row.publicCount ?? 0) + " públicas" : "",
                      sources.privateTopics ? (row.privateCount ?? 0) + " privadas" : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    summaries={catalog.data ? row.summaries : undefined}
                    flashcards={deckQuery.data && cardsQuery.data ? row.flashcards : undefined}
                  />
                );
                const linkClass =
                  "min-w-0 rounded-xl after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring";
                return (
                  <li key={row.name} className="min-w-0">
                    <Card className="study-catalog-row relative grid h-full min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5 p-4 transition-colors hover:border-ring/50 hover:bg-muted">
                      <StudyIconControl
                        target={target}
                        icon={iconPrefs.resolve(target)}
                        onEdit={userId ? editIcon : undefined}
                      />
                      {areaSlug ? (
                        <Link
                          className={linkClass}
                          to="/area-estudo/$area/$assunto"
                          params={{ area: areaSlug, assunto: studySlug(row.name) }}
                        >
                          {contents}
                        </Link>
                      ) : (
                        <Link
                          className={linkClass}
                          to="/area-estudo/$area"
                          params={{ area: studySlug(row.name) }}
                        >
                          {contents}
                        </Link>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        {!loading &&
          !resourceError &&
          !subjectSlug &&
          (!areaSlug && !areas.length ? (
            <div className="status-panel">
              Você ainda não tem resumos ou flashcards. Crie seu primeiro resumo para começar.
            </div>
          ) : activeArea && !activeArea.subjects.length ? (
            <div className="status-panel">
              Você ainda não tem materiais organizados por assunto nesta área.
            </div>
          ) : null)}

        {!subjectSlug && (!areaSlug || activeArea) && (
          <section id="materiais-estudo" aria-label="Ações de estudo" className="space-y-3">
            <h2 className="study-section-title">Seus materiais</h2>
            {summaryActions}
          </section>
        )}
      </div>
    </>
  );

  return (
    <div className="mx-auto min-w-0 max-w-5xl study-catalog space-y-5">
      {gallery}
      {!areaSlug && userId && (
        <div hidden={!showKits}>
          <StudyKitShelf
            userId={userId}
            view={{ studyKit, kitView, kitTopic }}
            onView={(search, replace = false) => {
              void navigate({
                to: "/area-estudo",
                search,
                replace,
                hash: search.studyKit ? "" : "kits-de-estudo",
                hashScrollIntoView: false,
                resetScroll: !replace,
              });
            }}
            openSummary={(item, trigger) => {
              opener.current = trigger;
              setSelectedSummary({ id: item.id, title: item.title });
              setEditing(null);
              setFullscreen(false);
              setOutlineOpen(false);
            }}
          />
        </div>
      )}

      {(!loading || !!selectedTab) && validTopic && (
        <Tabs
          value={tab}
          onValueChange={(tab) => {
            if (areaSlug && subjectSlug && tabs.some((item) => item.key === tab)) {
              setSelectedSummary(null);
              void navigate({
                to: "/area-estudo/$area/$assunto",
                params: { area: areaSlug, assunto: subjectSlug },
                search: { tab: tab as Tab, bank },
              });
            }
          }}
          className="min-w-0 space-y-4"
        >
          <TabsList
            aria-label="Conteúdos de estudo"
            className="flex w-full min-w-0 overflow-x-auto"
          >
            {tabs.map((item) => (
              <TabsTrigger key={item.key} value={item.key} className="min-h-11 px-3 sm:px-4">
                {item.label}{" "}
                {(item.key === "questoes" && (!sources.privateTopics || !sources.publicTopics)) ||
                (item.key === "resumo" && !catalog.data) ||
                (item.key === "flashcards" && (!deckQuery.data || !cardsQuery.data))
                  ? ""
                  : available[item.key]}
              </TabsTrigger>
            ))}
          </TabsList>
          {tab === "resumo" && (
            <TabsContent value="resumo" className="min-w-0 space-y-3">
              <h2 className="study-section-title">Resumos</h2>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <label className="block w-full max-w-sm text-sm text-muted-foreground">
                  Buscar resumo
                  <input
                    className={`${sel} mt-1 block`}
                    placeholder="Buscar resumo por título…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              {summaryActions}
              {excerpts.isError && (
                <div role="alert" className="status-panel">
                  Não foi possível carregar as prévias dos resumos.
                  <Button
                    variant="outline"
                    className="ms-2"
                    onClick={() => void excerpts.refetch()}
                  >
                    Tentar novamente
                  </Button>
                </div>
              )}
              {visibleSummaries.length ? (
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
                        <DropdownMenuContent
                          align="end"
                          onCloseAutoFocus={(event) => {
                            if (openingFromMenu.current) {
                              event.preventDefault();
                              openingFromMenu.current = false;
                            }
                          }}
                        >
                          <DropdownMenuItem
                            onSelect={() => {
                              openingFromMenu.current = true;
                              openSummary(summary);
                            }}
                          >
                            Abrir resumo
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              openingFromMenu.current = true;
                              openSummary(summary, true);
                            }}
                          >
                            Editar resumo
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="status-panel">
                  Nenhum resumo encontrado neste assunto.{" "}
                  {localDraft
                    ? "Você pode retomar o rascunho acima."
                    : "Crie o primeiro em “Novo resumo”."}
                </p>
              )}
              {pages > 1 && (
                <nav
                  className="flex flex-wrap items-center justify-between gap-2"
                  aria-label="Paginação de resumos"
                >
                  <Button
                    variant="outline"
                    className="min-h-10"
                    disabled={page === 0}
                    onClick={() => setPagination({ filterKey, page: page - 1 })}
                  >
                    Anterior
                  </Button>
                  <span className="text-sm text-muted-foreground">Página {page + 1}</span>
                  <Button
                    variant="outline"
                    className="min-h-10"
                    disabled={page + 1 >= pages}
                    onClick={() => setPagination({ filterKey, page: page + 1 })}
                  >
                    Próxima
                  </Button>
                </nav>
              )}
            </TabsContent>
          )}

          {tab === "flashcards" && activeArea && activeSubject && (
            <TabsContent value="flashcards" className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="study-section-title">Baralhos do assunto</h2>
                <Button asChild>
                  <Link
                    to="/flashcards/novo"
                    search={
                      activeArea.name === UNLINKED_LABEL
                        ? {}
                        : { area: activeArea.name, subject: activeSubject.name }
                    }
                  >
                    Criar baralho
                  </Link>
                </Button>
              </div>
              {visibleDecks.length ? (
                <ul
                  aria-label="Baralhos do assunto"
                  className="divide-y divide-border border-y border-border"
                >
                  {visibleDecks.map((deck) => (
                    <li
                      key={deck.id}
                      className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="break-words font-display text-xl font-semibold">
                          {deck.name}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {deck.cardCount.toLocaleString("pt-BR")}{" "}
                          {deck.cardCount === 1 ? "cartão" : "cartões"}
                        </p>
                        {deck.description && (
                          <p className="break-words text-sm text-muted-foreground">
                            {deck.description}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button asChild variant="outline">
                          <Link
                            to="/flashcards/$deckId"
                            params={{ deckId: deck.id }}
                            search={{
                              ...(areaSlug && subjectSlug
                                ? { studyArea: areaSlug, studySubject: subjectSlug }
                                : {}),
                            }}
                            aria-label={`Abrir baralho ${deck.name}`}
                          >
                            Abrir
                          </Link>
                        </Button>
                        {deck.cardCount > 0 && (
                          <Button asChild>
                            <Link
                              to="/flashcards/estudar/$deckId"
                              params={{ deckId: deck.id }}
                              search={{
                                ...(areaSlug && subjectSlug
                                  ? { studyArea: areaSlug, studySubject: subjectSlug }
                                  : {}),
                              }}
                              aria-label={`Estudar baralho ${deck.name}`}
                            >
                              Estudar
                            </Link>
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="status-panel">Você ainda não tem baralhos neste assunto.</p>
              )}
            </TabsContent>
          )}
          {tab === "questoes" && activeArea && activeSubject && areaSlug && subjectSlug && (
            <TabsContent value="questoes" className="min-w-0 space-y-4">
              <StudyTopicQuestions
                area={activeArea.name}
                subject={activeSubject.name}
                bank={
                  bank ??
                  (activeSubject.privateCount && !activeSubject.publicCount ? "private" : "public")
                }
                onBankChange={(next) => {
                  void navigate({
                    to: "/area-estudo/$area/$assunto",
                    params: { area: areaSlug, assunto: subjectSlug },
                    search: { tab: "questoes", bank: next },
                  });
                }}
              />
            </TabsContent>
          )}
        </Tabs>
      )}
      {iconTarget && (
        <StudyIconPicker
          target={iconTarget}
          current={iconPrefs.resolve(iconTarget)}
          onSave={(choice) => iconPrefs.update(iconTarget, choice)}
          onClose={closeIcon}
        />
      )}
      <SummaryWorkspace
        open={(!subjectSlug || insideKit || tab === "resumo") && !!(editing || selectedSummary)}
        title={
          editing === "new"
            ? restoreDraft
              ? "Rascunho de resumo"
              : "Novo resumo"
            : editing
              ? "Editar resumo"
              : (current?.title ?? selectedSummary?.title ?? "Resumo")
        }
        fullscreen={fullscreen}
        outlineOpen={outlineOpen}
        onOutlineChange={(open) => {
          if (open) setCommentsOpen(false);
          setOutlineOpen(open);
        }}
        wide={!!editing}
        reading={!editing}
        onFullscreenChange={setFullscreen}
        onClose={closeWorkspace}
        onRestoreFocus={restoreFocus}
        onCloseComments={() => setCommentsOpen(false)}
        commentsPanel={
          canAnnotate && commentsOpen ? (
            <SummaryCommentsPanel
              key={commentsId}
              notes={notes}
              active={activeComment}
              resolved={resolvedComments}
              loading={commentsQuery.isPending}
              failed={commentsQuery.isError}
              retry={() => void commentsQuery.refetch()}
              close={() => setCommentsOpen(false)}
              jump={jumpToComment}
              edit={editComment}
              remove={removeComment}
            />
          ) : undefined
        }
        actions={
          !editing &&
          current && (
            <>
              {canAnnotate && (
                <Button
                  type="button"
                  variant={commentsOpen ? "secondary" : "ghost"}
                  size="icon"
                  className="relative size-11"
                  aria-label="Comentários"
                  title="Comentários"
                  aria-expanded={commentsOpen}
                  onClick={() => {
                    if (!commentsOpen) setOutlineOpen(false);
                    setCommentsOpen(!commentsOpen);
                  }}
                >
                  <MessageSquare
                    aria-hidden="true"
                    className={commentsOpen ? "text-primary-text" : ""}
                  />
                  {notes.length > 0 && (
                    <span className="absolute right-0 top-0 rounded-full bg-primary px-1 text-[10px] leading-4 text-primary-foreground">
                      {notes.length}
                    </span>
                  )}
                </Button>
              )}
              <ShareToGroupButton kind="summary" id={current.id} title={current.title} />
              <Button
                type="button"
                variant="ghost"
                className="min-h-11"
                onClick={() => setEditing("edit")}
              >
                Editar
              </Button>
            </>
          )
        }
      >
        {editing !== "new" && !current && selectedSummary ? (
          detail.isError ? (
            <div role="alert" className="status-panel">
              Não foi possível abrir o resumo.
              <Button variant="outline" className="ms-2" onClick={() => void detail.refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : (
            <p role="status" className="status-panel">
              Carregando resumo…
            </p>
          )
        ) : editing ? (
          <SummaryEditor
            key={editing === "edit" ? current?.id : `new:${userId ?? ""}:${restoreDraft?.id ?? ""}`}
            ref={editor}
            fullWidth={fullscreen}
            onShowOutline={() => setOutlineOpen(true)}
            summary={editing === "edit" ? (current ?? null) : null}
            draftOwner={editing === "new" ? (userId ?? undefined) : undefined}
            localDraft={editing === "new" ? restoreDraft : null}
            defaultArea={search.area === UNLINKED_LABEL ? undefined : search.area}
            defaultSubject={search.area === UNLINKED_LABEL ? undefined : search.subject}
            onCancel={() => {
              setSelectedSummary(null);
              setEditing(null);
              setFullscreen(false);
              refreshDraft();
              if (editing === "edit") void invalidateCatalog();
            }}
            onSaved={async (id) => {
              await refreshSelected(id);
              refreshDraft();
              setEditing(null);
            }}
            onDeleted={async () => {
              opener.current = newSummary.current;
              setSelectedSummary(null);
              setEditing(null);
              setFullscreen(false);
              await invalidateCatalog();
            }}
          />
        ) : (
          current && (
            <article className={`min-w-0 space-y-5 ${fullscreen ? "" : "mx-auto max-w-3xl"}`}>
              <header className="space-y-3 border-b border-border pb-5">
                <h2 className="break-words font-display text-3xl font-semibold leading-tight sm:text-5xl">
                  {current.title}
                </h2>
                <SummaryBadges summary={current} />
              </header>
              <SummaryReader
                key={current.id}
                content={current.content}
                fullWidth={fullscreen}
                comments={
                  canAnnotate
                    ? {
                        notes,
                        create: createComment,
                        open: openComment,
                        onResolved: onResolvedComments,
                        jump: jumpComment,
                        area: current.area,
                        subject: current.subject,
                      }
                    : undefined
                }
              />
            </article>
          )
        )}
      </SummaryWorkspace>
    </div>
  );
}

function StudyBack({ areaSlug }: { areaSlug?: string | undefined }) {
  const label = (
    <>
      <ArrowLeft aria-hidden="true" /> Voltar
    </>
  );
  return areaSlug ? (
    <Link
      to="/area-estudo/$area"
      params={{ area: areaSlug }}
      className="study-back-link"
      aria-label="Voltar aos assuntos da área"
    >
      {label}
    </Link>
  ) : (
    <Link to="/area-estudo" className="study-back-link" aria-label="Voltar à Área de Estudo">
      {label}
    </Link>
  );
}

function StudySkeleton() {
  return (
    <div role="status" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <span className="sr-only">Carregando materiais de estudo…</span>
      {[0, 1, 2].map((n) => (
        <Skeleton key={n} aria-hidden="true" className="h-28 rounded-xl" />
      ))}
    </div>
  );
}

function StudyIconControl({
  target,
  icon,
  onEdit,
}: {
  target: StudyCatalogIconTarget;
  icon: StudyIconId;
  onEdit?: ((target: StudyCatalogIconTarget, opener: HTMLButtonElement) => void) | undefined;
}) {
  if (!onEdit) return <StudyIconBadge id={icon} />;
  const label = `Alterar ícone ${target.subject ? "do assunto" : "da área"} ${target.subject ?? target.area}`;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="group/icon relative z-10 size-11 shrink-0 p-0 [@media(pointer:coarse)]:ring-1 [@media(pointer:coarse)]:ring-border"
      title={label}
      aria-label={label}
      aria-haspopup="dialog"
      onClick={(event) => onEdit(target, event.currentTarget)}
    >
      <StudyIconBadge id={icon} />
      <Pencil
        aria-hidden="true"
        className="absolute -right-1 -bottom-1 hidden rounded-full bg-card p-0.5 text-primary-text group-hover/icon:block group-focus-visible/icon:block group-active/icon:block"
      />
    </Button>
  );
}

function MaterialCardContent({
  counts,
  name,
  summaries,
  flashcards,
}: {
  counts: string;
  name: string;
  summaries: number | undefined;
  flashcards: number | undefined;
}) {
  return (
    <>
      <CardHeader className="min-h-11 justify-center space-y-0 p-0">
        <CardTitle className="break-words font-display text-lg leading-snug">{name}</CardTitle>
      </CardHeader>
      <CardContent className="p-0 text-sm text-muted-foreground">
        {summaries === undefined
          ? "Resumos: —"
          : `${summaries.toLocaleString("pt-BR")} ${summaries === 1 ? "resumo" : "resumos"}`}{" "}
        ·{" "}
        {flashcards === undefined
          ? "Flashcards: —"
          : `${flashcards.toLocaleString("pt-BR")} ${flashcards === 1 ? "flashcard" : "flashcards"}`}
        {counts && <span className="block">{counts}</span>}
      </CardContent>
    </>
  );
}
