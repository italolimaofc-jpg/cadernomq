import { LoadingBlock } from "@/components/ui/skeleton";
import { EditorialPageHeading } from "@/components/EditorialPageHeading";
import { MaterialVotes } from "@/components/MaterialVotes";
import { useCommunityVotes } from "@/lib/community-votes";
import { ProfileAvatar } from "@/components/ProfileIdentity";
import { StudyGroups } from "@/components/StudyGroups";
import { parseGroupSearch } from "@/lib/study-groups";
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Copy, Download, Eye, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { CommunityKits } from "@/components/StudyKits";
import { parseKitSearch } from "@/lib/study-kits";
import { CommunityNotebooks } from "@/components/CommunityNotebooks";
import { SummaryReader } from "@/components/SummaryReader";
import { SummaryWorkspace } from "@/components/SummaryWorkspace";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/lib/store";
import { downloadDeckPayload } from "@/lib/flashcard-json";
import {
  SUMMARY_PAGE_SIZE,
  matchesCommunitySummary,
  useInvalidateSummaryCatalog,
  useSummaryCatalog,
  useSummaryDetail,
  useSummaryExcerpts,
} from "@/lib/summary-catalog";

export const Route = createFileRoute("/comunidade")({
  validateSearch: (s: Record<string, unknown>) => ({
    ...parseKitSearch(s),
    ...parseGroupSearch(s),
    ...(s["deckTab"] === true ? { deckTab: true as const } : {}),
    ...(typeof s["deckArea"] === "string" ? { deckArea: s["deckArea"].slice(0, 160) } : {}),
    ...(typeof s["deckSubject"] === "string"
      ? { deckSubject: s["deckSubject"].slice(0, 200) }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "Comunidade — Caderno" },
      {
        name: "description",
        content: "Resumos, baralhos, cadernos e kits de estudo compartilhados pela comunidade.",
      },
      { property: "og:title", content: "Comunidade — Caderno" },
      {
        property: "og:description",
        content: "Resumos, baralhos, cadernos e kits de estudo compartilhados pela comunidade.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CommunityPage,
});

type ItemInfo = {
  id: string;
  title: string;
  area: string;
  subject: string;
  user_id: string;
  extra: string;
};
type PublicSummary = ItemInfo & { kind: "summary"; copies: null };
type Item = PublicSummary | (ItemInfo & { kind: "deck"; copies: number | null });

function CommunityPage() {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  return <CommunityCatalog key={userId} userId={userId} />;
}

function CommunityCatalog({ userId }: { userId: string | null }) {
  const navigate = useNavigate();
  const { kit, kitTab, group, groupTab, groupInvite, groupView, deckTab, deckArea, deckSubject } =
    useSearch({
      from: "/comunidade",
    });
  const [materialTab, setTab] = useState<"summary" | "deck" | "notebook">("summary");
  const tab = groupTab ? "groups" : kitTab || kit ? "kit" : deckTab ? "deck" : materialTab;
  const materials = tab === "summary" || tab === "deck";
  const catalog = useSummaryCatalog(userId, false, tab === "summary", true);
  const invalidateCatalog = useInvalidateSummaryCatalog(userId);
  const decks = useQuery({
    queryKey: ["community-decks", userId],
    enabled: !!userId && tab === "deck",
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("flashcard_decks")
        .select("id,name,description,area,subject,user_id,copies_count")
        .eq("is_public", true)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .limit(300)
        .abortSignal(signal);
      if (error) throw error;
      return data.map((x) => ({
        id: x.id,
        kind: "deck" as const,
        title: x.name,
        area: x.area,
        subject: x.subject,
        user_id: x.user_id,
        copies: x.copies_count,
        extra: x.description ?? "",
      }));
    },
  });
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [area, setArea] = useState(deckTab ? (deckArea ?? "") : "");
  const [subject, setSubject] = useState(deckTab ? (deckSubject ?? "") : "");
  useEffect(() => {
    if (deckTab) {
      setArea(deckArea ?? "");
      setSubject(deckSubject ?? "");
    }
  }, [deckTab, deckArea, deckSubject]);
  const [busy, setBusy] = useState<string | null>(null);
  const copying = useRef(false);
  const [preview, setPreview] = useState<PublicSummary | null>(null);
  const detail = useSummaryDetail(userId, preview?.id ?? null, true);
  const [fullscreen, setFullscreen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const previewOpener = useRef<HTMLButtonElement>(null);

  function openPreview(summary: PublicSummary, trigger: HTMLButtonElement) {
    previewOpener.current = trigger;
    setFullscreen(false);
    setOutlineOpen(false);
    setPreview(summary);
  }

  useEffect(() => {
    const timer = setTimeout(() => setTerm(q.trim().toLowerCase()), 250);
    return () => clearTimeout(timer);
  }, [q]);

  const publicSummaries = useMemo(
    () =>
      (catalog.data ?? [])
        .filter((row) => row.is_public)
        .sort((a, b) =>
          a.created_at > b.created_at
            ? -1
            : a.created_at < b.created_at
              ? 1
              : a.id.localeCompare(b.id),
        ),
    [catalog.data],
  );
  const ofTab = tab === "summary" ? publicSummaries : (decks.data ?? []);
  const areas = [...new Set(ofTab.map((i) => i.area))].sort();
  const subjects = [
    ...new Set(ofTab.filter((i) => !area || i.area === area).map((i) => i.subject)),
  ].sort();
  const matchesTopic = (item: { area: string; subject: string }) =>
    (!area || item.area === area) && (!subject || item.subject === subject);
  const topicSummaries = useMemo(
    () =>
      tab === "summary"
        ? publicSummaries.filter(
            (item) => (!area || item.area === area) && (!subject || item.subject === subject),
          )
        : [],
    [tab, publicSummaries, area, subject],
  );
  const searchExcerpts = useSummaryExcerpts(
    userId,
    topicSummaries,
    true,
    tab === "summary" && !!term,
  );
  const matchingSummaries = term
    ? topicSummaries.filter((row) =>
        matchesCommunitySummary(row, searchExcerpts.data?.[row.id] ?? "", term),
      )
    : topicSummaries;
  const filterKey = JSON.stringify([area, subject, term]);
  const [pagination, setPagination] = useState({ filterKey, page: 0 });
  const pages = Math.max(1, Math.ceil(matchingSummaries.length / SUMMARY_PAGE_SIZE));
  const page = Math.min(pagination.filterKey === filterKey ? pagination.page : 0, pages - 1);
  const pageRows = matchingSummaries.slice(
    page * SUMMARY_PAGE_SIZE,
    (page + 1) * SUMMARY_PAGE_SIZE,
  );
  const pageExcerpts = useSummaryExcerpts(userId, pageRows, true, tab === "summary" && !term);
  const summaryExcerpts = term ? searchExcerpts.data : pageExcerpts.data;
  const shown: Item[] =
    tab === "summary"
      ? pageRows.map((row) => ({
          ...row,
          kind: "summary",
          copies: null,
          extra: summaryExcerpts?.[row.id] ?? "",
        }))
      : (decks.data ?? []).filter(
          (i) => matchesTopic(i) && (i.title + " " + i.extra).toLowerCase().includes(term),
        );
  const votes = useCommunityVotes(
    userId,
    tab === "deck" ? "deck" : "summary",
    shown.map((item) => item.id),
    materials,
  );
  const total = tab === "summary" ? matchingSummaries.length : shown.length;
  const searchPending =
    tab === "summary" && !!term && topicSummaries.length > 0 && searchExcerpts.isPending;
  const listQuery = tab === "summary" ? catalog : decks;
  const loading = listQuery.isPending || searchPending;
  const error = listQuery.isError && !listQuery.data
    ? listQuery
    : tab === "summary" && !!term && searchExcerpts.isError && !searchExcerpts.data
      ? searchExcerpts
      : null;

  const authorIds = [...new Set(shown.map((i) => i.user_id))].sort();
  const { data: authors = {} } = useQuery({
    queryKey: ["community-authors", userId, authorIds],
    enabled: !!userId && materials && !loading && !error && authorIds.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .rpc("community_authors_v2", { p_ids: authorIds })
        .abortSignal(signal);
      if (error) throw error;
      return Object.fromEntries(
        data.map((a) => [a.id, { name: a.display_name ?? "Estudante", path: a.avatar_path }]),
      );
    },
  });

  async function fork(i: Item) {
    if (copying.current) return;
    copying.current = true;
    setBusy(i.id);
    try {
      if (i.kind === "summary") {
        const { error } = await supabase.rpc("fork_summary", { p_summary_id: i.id });
        if (error) throw error;
        toast.success("Resumo copiado para seu caderno");
        setPreview(null);
        await invalidateCatalog();
        void navigate({ to: "/area-estudo", search: { tab: "resumo" } });
      } else {
        const { data, error } = await supabase.rpc("fork_deck", { target_deck_id: i.id });
        if (error || !data) throw error ?? new Error();
        toast.success("Baralho copiado para seu caderno");
        window.location.assign(`/flashcards/${data}`);
      }
    } catch {
      toast.error("Não foi possível copiar agora.");
    } finally {
      copying.current = false;
      setBusy(null);
    }
  }

  async function downloadDeck(id: string) {
    try {
      const { data, error } = await supabase.rpc("export_public_flashcard_deck", {
        target_deck_id: id,
      });
      if (error) throw error;
      downloadDeckPayload(data);
    } catch {
      toast.error("Não foi possível baixar o baralho.");
    }
  }

  const sel = "field text-sm";
  const filtered = !!(term || area || subject);
  function selectTab(value: string) {
    if (value === tab) return;
    if (value === "groups") {
      void navigate({ to: "/comunidade", search: { groupTab: true } });
      return;
    }
    if (value === "kit") {
      void navigate({ to: "/comunidade", search: { kitTab: true } });
      return;
    }
    if (value !== "summary" && value !== "deck" && value !== "notebook") return;
    setTab(value);
    if (tab === "kit" || tab === "groups" || deckTab)
      void navigate({ to: "/comunidade", search: {} });
    setArea("");
    setSubject("");
  }

  return (
    <div
      className={`mx-auto min-w-0 community-catalog space-y-5 ${tab === "groups" ? "group-community max-w-7xl" : "max-w-5xl"} ${tab === "groups" && group ? "group-room-open" : ""}`}
    >
      <header className="editorial-community-header">
        <div className="web-only"><EditorialPageHeading kicker="Conhecimento compartilhado" title="Comunidade" description={tab === "groups" ? "Grupos de estudo, públicos e privados." : "Explore materiais públicos compartilhados por outros estudantes."} art="comunidade" /></div>
        <div className="native-only"><h1 className="study-title">Comunidade</h1>
        <p className="mt-2 text-muted-foreground">
          {tab === "groups"
            ? "Grupos de estudo · públicos e privados"
            : "Explorar materiais públicos compartilhados por outros estudantes."}
        </p></div>
      </header>

      <Tabs value={tab} onValueChange={selectTab} className="space-y-4">
        <TabsList
          className="community-section-tabs grid w-full grid-cols-2 overflow-visible sm:flex"
          aria-label="Materiais da comunidade"
        >
          {(
            [
              ["summary", "Resumos da Comunidade"],
              ["deck", "Baralhos da Comunidade"],
              ["notebook", "Cadernos"],
              ["kit", "Kits de estudo"],
              ["groups", "Grupos"],
            ] as const
          ).map(([kind, label]) => (
            <TabsTrigger
              aria-label={kind === "deck" ? "Flashcards · Baralhos da Comunidade" : label}
              key={kind}
              value={kind}
              onClick={() => selectTab(kind)}
              className="min-w-0 whitespace-normal px-2 sm:px-4"
            >
              {
                {
                  summary: "Resumos",
                  deck: "Flashcards",
                  notebook: "Cadernos",
                  kit: "Kits",
                  groups: "Grupos",
                }[kind]
              }
            </TabsTrigger>
          ))}
        </TabsList>
        {tab === "notebook" && userId && (
          <TabsContent value="notebook">
            <CommunityNotebooks userId={userId} />
          </TabsContent>
        )}
        {tab === "kit" && (
          <TabsContent value="kit">
            {userId ? (
              <CommunityKits userId={userId} edition={kit} />
            ) : (
              <div className="status-panel">
                Entre na sua conta para abrir ou importar um kit de estudo.
              </div>
            )}
          </TabsContent>
        )}
        {tab === "groups" && (
          <TabsContent value="groups">
            {userId ? (
              <StudyGroups
                owner={userId}
                group={group}
                invite={groupInvite}
                view={groupView}
                change={(next) =>
                  void navigate({
                    to: "/comunidade",
                    search: { groupTab: true, ...next },
                    resetScroll: false,
                  })
                }
              />
            ) : (
              <div className="status-panel">
                Entre na sua conta para participar de grupos privados.
              </div>
            )}
          </TabsContent>
        )}
        {materials && (
          <div
            role="group"
            aria-label="Filtrar materiais"
            className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]"
          >
            <div className="relative col-span-2 min-w-0 sm:col-span-1">
              <Search
                className="pointer-events-none absolute start-3 top-3.5 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                ref={searchInput}
                className={`${sel} ps-9`}
                aria-label="Buscar na comunidade"
                placeholder={tab === "summary" ? "Buscar resumos…" : "Buscar baralhos…"}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <select
              className={sel}
              aria-label="Área"
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
                setSubject("");
              }}
            >
              <option value="">Todas as áreas</option>
              {areas.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
            <select
              className={sel}
              aria-label="Assunto"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            >
              <option value="">Todos os assuntos</option>
              {subjects.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </div>
        )}
        {materials && (
          <TabsContent value={tab} className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <p role="status" className="text-sm text-muted-foreground">
                {loading
                  ? ""
                  : error
                    ? ""
                    : `${total} ${total === 1 ? "resultado" : "resultados"}`}
              </p>
              {filtered && (
                <button
                  type="button"
                  className="quiet-action underline underline-offset-4"
                  onClick={() => {
                    searchInput.current?.focus();
                    setQ("");
                    setArea("");
                    setSubject("");
                  }}
                >
                  Limpar filtros
                </button>
              )}
            </div>
            {error && (
              <div role="alert" className="status-panel">
                Não foi possível carregar os materiais.
                <Button variant="outline" className="ms-2" onClick={() => void error.refetch()}>
                  Tentar novamente
                </Button>
              </div>
            )}
            {tab === "summary" && !term && pageExcerpts.isError && (
              <div role="alert" className="status-panel">
                Não foi possível carregar as prévias dos resumos.
                <Button
                  variant="outline"
                  className="ms-2"
                  onClick={() => void pageExcerpts.refetch()}
                >
                  Tentar novamente
                </Button>
              </div>
            )}
            {loading && !error && <LoadingBlock kind="list" label="Carregando materiais…" />}
            {!loading &&
              !error &&
              (!shown.length ? (
                <p className="border-y border-border py-5 text-muted-foreground">
                  {filtered
                    ? "Nenhum material corresponde aos filtros."
                    : "Ainda não há materiais compartilhados nesta aba."}
                </p>
              ) : (
                <ul className="divide-y divide-border border-y border-border">
                  {shown.map((item) => (
                    <li
                      key={item.id}
                      className="grid min-w-0 gap-3 py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center"
                    >
                      <div className="min-w-0">
                        <h2 className="break-words font-display text-xl font-semibold">
                          {item.title}
                        </h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            <ProfileAvatar
                              name={authors[item.user_id]?.name ?? "Estudante"}
                              path={authors[item.user_id]?.path}
                              className="size-6"
                            />
                            {authors[item.user_id]?.name ?? "Estudante"}
                          </span>{" "}
                          · {item.area} · {item.subject}
                          {item.copies !== null
                            ? ` · ${item.copies} ${item.copies === 1 ? "cópia" : "cópias"}`
                            : ""}
                        </p>
                        {item.extra && (
                          <p className="mt-2 line-clamp-2 max-w-prose break-words text-sm text-muted-foreground">
                            {item.extra}
                          </p>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <MaterialVotes id={item.id} title={item.title} votes={votes} />
                        {item.kind === "summary" && (
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11"
                            aria-haspopup="dialog"
                            aria-label={`Ver prévia de ${item.title}`}
                            onClick={(event) => openPreview(item, event.currentTarget)}
                          >
                            <Eye aria-hidden="true" /> Ver prévia
                          </Button>
                        )}
                        {item.kind === "deck" && (
                          <Button
                            type="button"
                            variant="ghost"
                            className="min-h-11"
                            onClick={() => void downloadDeck(item.id)}
                          >
                            <Download aria-hidden="true" /> Baixar JSON
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant={item.kind === "summary" ? "ghost" : "outline"}
                          className="min-h-11"
                          disabled={busy !== null}
                          onClick={() => void fork(item)}
                        >
                          <Copy aria-hidden="true" />{" "}
                          {busy === item.id ? "Copiando…" : "Copiar para meu caderno"}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ))}
            {!loading && !error && tab === "summary" && pages > 1 && (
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
      </Tabs>
      <SummaryWorkspace
        open={!!preview}
        title={preview?.title ?? "Prévia do resumo"}
        description="Prévia do resumo da Comunidade. Ler não copia o resumo para sua conta."
        fullscreen={fullscreen}
        reading
        onFullscreenChange={setFullscreen}
        outlineOpen={outlineOpen}
        onOutlineChange={setOutlineOpen}
        onClose={() => setPreview(null)}
        onRestoreFocus={() =>
          (previewOpener.current?.isConnected ? previewOpener.current : searchInput.current)?.focus(
            { preventScroll: true },
          )
        }
        actions={
          preview &&
          detail.data && (
            <Button
              type="button"
              className="min-h-11"
              disabled={busy !== null}
              aria-label="Copiar para meu caderno"
              onClick={() => void fork(preview)}
            >
              <Copy aria-hidden="true" />
              {busy === preview.id ? (
                "Copiando…"
              ) : (
                <>
                  <span className="sm:hidden">Copiar</span>
                  <span className="hidden sm:inline">Copiar para meu caderno</span>
                </>
              )}
            </Button>
          )
        }
      >
        {preview && (
          <>
            <p className="mb-4 break-words text-xs text-muted-foreground">
              Prévia · {authors[preview.user_id]?.name ?? "Estudante"} · {preview.area} ·{" "}
              {preview.subject}
            </p>
            {detail.isError && !detail.data ? (
              <div role="alert" className="status-panel">
                Não foi possível abrir o resumo.
                <Button variant="outline" className="ms-2" onClick={() => void detail.refetch()}>
                  Tentar novamente
                </Button>
              </div>
            ) : detail.data ? (
              <SummaryReader content={detail.data.content} fullWidth={fullscreen} />
            ) : (
              <LoadingBlock kind="summary" label="Carregando resumo…" />
            )}
          </>
        )}
      </SummaryWorkspace>
    </div>
  );
}
