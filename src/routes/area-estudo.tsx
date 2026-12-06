import { saveLastStudyTopic } from "@/lib/dashboard-today";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Ellipsis, FileText, Maximize2, Minimize2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useStore } from "@/lib/store";
import { SummaryReader } from "@/components/SummaryReader";
import { Button } from "@/components/ui/button";
import { SummaryEditor, type Summary } from "@/components/SummaryEditor";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { summaryExcerpt } from "@/lib/summary-content";

type Tab = "resumo" | "flashcards" | "questoes";
type Search = { area?: string | undefined; subject?: string | undefined; tab?: Tab | undefined };
type MetaRow = { kind: string; value: string; parent: string | null; n: number };
type Deck = { id: string; name: string; description: string | null; area: string; subject: string };

export const Route = createFileRoute("/area-estudo")({
  head: () => ({
    meta: [
      { title: "Área de Estudo — Caderno de Questões" },
      { name: "description", content: "Resumo, flashcards e questões de cada assunto em um só lugar." },
      { property: "og:title", content: "Área de Estudo — Caderno de Questões" },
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
const summaryColumns = "id,user_id,title,area,subject,content,is_public,created_at,updated_at";
const dateInPtBr = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "UTC" });

function SummaryBadges({ summary }: { summary: Summary }) {
  return (
    <span className="flex min-w-0 flex-wrap gap-1.5">
      <span className="max-w-full whitespace-normal break-words rounded border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">{summary.area}</span>
      <span className="max-w-full whitespace-normal break-words rounded border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">{summary.subject}</span>
      <span className="rounded border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">{summary.is_public ? "Público" : "Privado"}</span>
    </span>
  );
}

function SummaryRow({
  summary,
  own,
  onOpen,
}: {
  summary: Summary;
  own: boolean;
  onOpen: () => void;
}) {
  const preview = useMemo(() => summaryExcerpt(summary.content), [summary.content]);
  const lastUpdate = new Date(summary.updated_at);
  return (
    <button
      type="button"
      id={`resumo-card-${summary.id}`}
      className="flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-md p-3 text-left transition-colors hover:bg-muted"
      onClick={onOpen}
    >
      <FileText aria-hidden="true" className="mt-0.5 size-[18px] shrink-0 text-info-text" />
      <span className="grid min-w-0 flex-1 gap-1.5">
        <span className="break-words font-display text-lg font-semibold">{summary.title}</span>
        <SummaryBadges summary={summary} />
        <span className="line-clamp-2 break-words text-sm text-muted-foreground">{preview || "Sem prévia de texto."}</span>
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

function SelectedSummary({
  summary,
  isAuthor,
  copying,
  onEdit,
  onFork,
}: {
  summary: Summary;
  isAuthor: boolean;
  copying: boolean;
  onEdit: () => void;
  onFork: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const focusTrigger = useRef<HTMLButtonElement>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => { headingRef.current?.focus(); }, []);

  useEffect(() => {
    if (!focused) return;
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => { root.style.overflow = previousOverflow; };
  }, [focused]);

  return (
    <article className="mx-auto min-w-0 max-w-3xl space-y-4 rounded-lg border border-border bg-card p-4 text-foreground md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h2 ref={headingRef} tabIndex={-1} className="break-words font-display text-2xl">{summary.title}</h2>
          <SummaryBadges summary={summary} />
        </div>
        <div className="flex min-w-0 flex-wrap gap-2">
          <Button
            type="button"
            ref={focusTrigger}
            variant="outline"
            className="min-h-10"
            onClick={() => {
              const dialog = dialogRef.current;
              if (!dialog?.open) {
                dialog?.showModal();
                setFocused(Boolean(dialog?.open));
              }
            }}
          >
            <Maximize2 aria-hidden="true" /> Tela cheia
          </Button>
          {isAuthor ? (
            <Button type="button" variant="outline" className="min-h-10" onClick={onEdit}>Editar</Button>
          ) : (
            <Button type="button" variant="outline" className="min-h-10 max-w-full whitespace-normal" disabled={copying} onClick={onFork}>{copying ? "Copiando…" : "Copiar para minha conta"}</Button>
          )}
        </div>
      </header>
      {!focused && <SummaryReader content={summary.content} />}
      <dialog
        ref={dialogRef}
        aria-labelledby="summary-focus-title"
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-x-hidden overflow-y-auto overscroll-contain border-0 bg-background p-4 text-foreground md:p-8"
        onClose={() => {
          setFocused(false);
          focusTrigger.current?.focus();
        }}
      >
        <div className="mx-auto min-w-0 max-w-4xl space-y-6">
          <header className="flex flex-wrap items-start justify-between gap-3">
            <h2 id="summary-focus-title" className="min-w-0 break-words font-display text-2xl">{summary.title}</h2>
            <Button type="button" variant="outline" className="min-h-10" onClick={() => dialogRef.current?.close()}>
              <Minimize2 aria-hidden="true" /> Sair da tela cheia
            </Button>
          </header>
          {focused && <SummaryReader content={summary.content} />}
        </div>
      </dialog>
    </article>
  );
}

function AreaEstudo() {
  const { session } = useStore();
  const userId = session?.user.id ?? null;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: Tab = search.tab ?? "resumo";

  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [meta, setMeta] = useState<MetaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [copying, setCopying] = useState(false);
  const [selectedSummary, setSelectedSummary] = useState<Summary | null>(null);
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const requestId = useRef(0);
  const returnFocusId = useRef<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => { setDebouncedQuery(query.trim()); setPage(0); }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => { setPage(0); }, [search.area, search.subject]);

  useEffect(() => {
    if (userId && search.area && search.subject) {
      saveLastStudyTopic(userId, { area: search.area, subject: search.subject, tab });
    }
  }, [userId, search.area, search.subject, tab]);

  const load = useCallback(async () => {
    if (!userId) return;
    const request = ++requestId.current;
    setLoading(true);
    let summariesQuery = supabase.from("summaries")
      .select(summaryColumns)
      .order("title").order("id").range(page * 25, page * 25 + 25);
    if (search.area) summariesQuery = summariesQuery.eq("area", search.area);
    if (search.subject) summariesQuery = summariesQuery.eq("subject", search.subject);
    if (debouncedQuery) summariesQuery = summariesQuery.ilike("title", `%${debouncedQuery.replace(/[%_]/g, "\\$&")}%`);
    const [s, d, m] = await Promise.all([
      summariesQuery,
      supabase.from("flashcard_decks").select("id,name,description,area,subject").eq("user_id", userId ?? "").order("name"),
      supabase.rpc("get_public_filter_meta"),
    ]);
    if (request !== requestId.current) return;
    if (s.error || d.error || m.error) toast.error("Não foi possível carregar todos os conteúdos. Tente novamente.");
    setHasMore((s.data?.length ?? 0) > 25);
    setSummaries((s.data ?? []).slice(0, 25) as Summary[]);
    setDecks((d.data ?? []) as Deck[]);
    setMeta(((m.data ?? []) as MetaRow[]).map((r) => ({ ...r, n: Number(r.n) })));
    setLoading(false);
  }, [userId, search.area, search.subject, page, debouncedQuery]);

  useEffect(() => { void load(); }, [load]);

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
  const visibleSummaries = summaries.filter((x) => matches(x.area, x.subject));
  const visibleDecks = decks.filter((x) => matches(x.area, x.subject));
  const current = selectedSummary;
  const isAuthor = !!current && current.user_id === userId;

  useEffect(() => {
    if (current || editing || loading || !returnFocusId.current) return;
    document.getElementById(`resumo-card-${returnFocusId.current}`)?.focus();
    returnFocusId.current = null;
  }, [current, editing, loading]);

  const publicCount = useMemo(() => {
    if (search.subject) {
      return meta.filter((r) => r.kind === "subject" && r.value === search.subject && (!search.area || r.parent === search.area)).reduce((t, r) => t + r.n, 0);
    }
    if (search.area) return meta.filter((r) => r.kind === "area" && r.value === search.area).reduce((t, r) => t + r.n, 0);
    return null;
  }, [meta, search.area, search.subject]);

  async function refreshSelected(id: string) {
    const [, result] = await Promise.all([
      load(),
      supabase.from("summaries").select(summaryColumns).eq("id", id).maybeSingle(),
    ]);
    if (result.error || !result.data) {
      setSelectedSummary(null);
      toast.error("Não foi possível abrir o resumo. Procure-o na lista.");
      return;
    }
    setSelectedSummary(result.data);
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
    <div className="min-w-0 space-y-5">
      <h1 className="page-title">Área de Estudo</h1>

      <Tabs
        value={tab}
        onValueChange={(value) => setSearch({ tab: tabs.find((item) => item.key === value)?.key })}
        className="min-w-0 space-y-4"
      >
      {!editing && (
        <>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Área
              <select className={sel} value={search.area ?? ""} onChange={(e) => setSearch({ area: e.target.value || undefined, subject: undefined })}>
                <option value="">Todas as áreas</option>
                {areas.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Assunto
              <select className={sel} value={search.subject ?? ""} onChange={(e) => setSearch({ subject: e.target.value || undefined })}>
                <option value="">Todos os assuntos</option>
                {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          </div>

            <TabsList aria-label="Tríade do conhecimento">
              {tabs.map((item) => (
                <TabsTrigger key={item.key} value={item.key}>
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
        </>
      )}

        {loading && !editing && (
          <p role="status" className="status-panel">
            Carregando conteúdos…
          </p>
        )}

      {(!loading || editing) && tab === "resumo" && (
          <TabsContent value="resumo" className="min-w-0 space-y-4">
            {editing ? (
            <SummaryEditor
              key={editing === "edit" ? current?.id : "new"}
              summary={editing === "edit" ? current : null}
              defaultArea={search.area}
              defaultSubject={search.subject}
              onCancel={() => setEditing(null)}
              onSaved={async (id) => { await refreshSelected(id); setEditing(null); }}
              onDeleted={async () => { setSelectedSummary(null); setEditing(null); await load(); }}
            />
          ) : (
            <>
                <div className="flex flex-wrap items-end justify-between gap-2">
                  {!current && (
                    <label className="block w-full max-w-sm text-sm text-muted-foreground">
                      Buscar resumo
                      <input
                        className={`${sel} mt-1 block`}
                        placeholder="Buscar resumo por título…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                  )}
                {current && (
                  <Button variant="outline" className="min-h-10" onClick={() => {
                    returnFocusId.current = current.id;
                    setSelectedSummary(null);
                  }}>
                    <ArrowLeft aria-hidden="true" /> Voltar para a lista
                  </Button>
                )}
                <Button className="min-h-10" onClick={() => setEditing("new")}>+ Novo resumo</Button>
              </div>

              {current ? (
                <SelectedSummary
                  key={current.id}
                  summary={current}
                  isAuthor={isAuthor}
                  copying={copying}
                  onEdit={() => setEditing("edit")}
                    onFork={() => void fork(current.id)}
                />
              ) : (
                <>
                  {visibleSummaries.length ? (
                      <ul
                        className="paper-card divide-y divide-border"
                        aria-label="Resumos encontrados"
                      >
                        {visibleSummaries.map((summary) => (
                          <li key={summary.id} className="flex min-w-0 items-start gap-1 p-1">
                            <SummaryRow
                              summary={summary}
                              own={summary.user_id === userId}
                              onOpen={() => setSelectedSummary(summary)}
                            />
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="shrink-0"
                                  aria-label={`Ações para ${summary.title}`}
                                  title="Ações do resumo"
                                >
                                  <Ellipsis />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => setSelectedSummary(summary)}>
                                  Abrir resumo
                                </DropdownMenuItem>
                                {summary.user_id === userId ? (
                                  <DropdownMenuItem
                                    onSelect={() => {
                                      setSelectedSummary(summary);
                                      setEditing("edit");
                                    }}
                                  >
                                    Editar resumo
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem
                                    disabled={copying}
                                    onSelect={() => void fork(summary.id)}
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
                        Nenhum resumo para este filtro ainda. Crie o primeiro em “+ Novo resumo”.
                    </p>
                  )}
                  {(page > 0 || hasMore) && (
                    <nav className="flex flex-wrap items-center justify-between gap-2" aria-label="Paginação de resumos">
                      <Button variant="outline" className="min-h-10" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
                      <span className="text-sm text-muted-foreground">Página {page + 1}</span>
                      <Button variant="outline" className="min-h-10" disabled={!hasMore} onClick={() => setPage((p) => p + 1)}>Próxima</Button>
                    </nav>
                  )}
                </>
              )}
            </>
          )}
          </TabsContent>
      )}

      {!loading && tab === "flashcards" && (
          <TabsContent value="flashcards" className="space-y-3">
            {visibleDecks.length === 0 ? (
            <div className="paper-card space-y-3 p-4 text-sm text-muted-foreground">
              <p>Você ainda não tem baralhos {search.subject ? `de ${search.subject}` : search.area ? `de ${search.area}` : ""}.</p>
              <Link to="/flashcards/novo" className="chip inline-flex min-h-10 items-center">Criar baralho</Link>
            </div>
          ) : (
            visibleDecks.map((d) => (
              <div key={d.id} className="paper-card flex min-w-0 flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{d.name}</p>
                  <p className="text-xs text-muted-foreground">{d.area} · {d.subject}</p>
                  {d.description && <p className="mt-1 text-sm text-muted-foreground">{d.description}</p>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Link to="/flashcards/$deckId" params={{ deckId: d.id }} className="chip inline-flex min-h-10 items-center">Abrir</Link>
                  <Link to="/flashcards/estudar/$deckId" params={{ deckId: d.id }} className="btn-primary inline-flex min-h-10 items-center">Iniciar estudo</Link>
                </div>
              </div>
            ))
          )}
          </TabsContent>
        )}

      {!loading && tab === "questoes" && (
          <TabsContent value="questoes" className="paper-card space-y-3 p-4">
          <p className="text-sm text-muted-foreground">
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
    </div>
  );
}
