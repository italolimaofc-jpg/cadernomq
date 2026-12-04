import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useStore } from "@/lib/store";
import { MarkdownView } from "@/components/MarkdownView";
import { SummaryEditor, type Summary } from "@/components/SummaryEditor";
import { cn } from "@/lib/utils";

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

const sel = "min-h-10 w-full min-w-0 rounded border border-border bg-card px-2 py-1.5 text-sm text-foreground";
const byName = (a: string, b: string) => a.localeCompare(b, "pt-BR");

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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);

  const load = useCallback(async () => {
    const [s, d, m] = await Promise.all([
      supabase.from("summaries").select("*").order("title"),
      supabase.from("flashcard_decks").select("id,name,description,area,subject").eq("user_id", userId ?? "").order("name"),
      supabase.rpc("get_public_filter_meta"),
    ]);
    setSummaries((s.data ?? []) as Summary[]);
    setDecks((d.data ?? []) as Deck[]);
    setMeta(((m.data ?? []) as MetaRow[]).map((r) => ({ ...r, n: Number(r.n) })));
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const setSearch = (patch: Partial<Search>) =>
    void navigate({ search: (prev: Search) => ({ ...prev, ...patch }), replace: true });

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
  const current = visibleSummaries.find((x) => x.id === selectedId) ?? visibleSummaries[0] ?? null;
  const isAuthor = !!current && current.user_id === userId;

  const publicCount = useMemo(() => {
    if (search.subject) {
      return meta.filter((r) => r.kind === "subject" && r.value === search.subject && (!search.area || r.parent === search.area)).reduce((t, r) => t + r.n, 0);
    }
    if (search.area) return meta.filter((r) => r.kind === "area" && r.value === search.area).reduce((t, r) => t + r.n, 0);
    return null;
  }, [meta, search.area, search.subject]);

  async function fork() {
    if (!current) return;
    const { data, error } = await supabase.rpc("fork_summary", { p_summary_id: current.id });
    if (error) {
      toast.error("Não foi possível copiar o resumo.");
      return;
    }
    toast.success("Resumo copiado para a sua conta");
    await load();
    if (data) setSelectedId(data as string);
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "resumo", label: "Resumo" },
    { key: "flashcards", label: "Flashcards" },
    { key: "questoes", label: "Questões" },
  ];

  return (
    <div className="min-w-0 space-y-5 overflow-x-clip">
      <h1 className="font-display text-4xl">Área de Estudo</h1>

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

      <div className="flex gap-2" role="tablist" aria-label="Tríade do conhecimento">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setSearch({ tab: t.key })}
            className={cn("chip min-h-10 flex-1 justify-center", tab === t.key && "chip-active")}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading && <p className="py-8 text-center text-muted-foreground">Carregando…</p>}

      {!loading && tab === "resumo" && (
        <div className="min-w-0 space-y-4">
          {editing ? (
            <SummaryEditor
              summary={editing === "edit" ? current : null}
              defaultArea={search.area}
              defaultSubject={search.subject}
              onCancel={() => setEditing(null)}
              onSaved={async (id) => { setEditing(null); await load(); setSelectedId(id); }}
              onDeleted={async () => { setEditing(null); setSelectedId(null); await load(); }}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {visibleSummaries.length > 1 && (
                  <select className={cn(sel, "sm:max-w-xs")} value={current?.id ?? ""} onChange={(e) => setSelectedId(e.target.value)} aria-label="Escolher resumo">
                    {visibleSummaries.map((x) => (
                      <option key={x.id} value={x.id}>{x.title}{x.user_id !== userId ? " (público)" : ""}</option>
                    ))}
                  </select>
                )}
                <button className="chip min-h-10" onClick={() => setEditing("new")}>+ Novo resumo</button>
              </div>

              {current ? (
                <article className="paper-card min-w-0 space-y-4 p-4 md:p-6">
                  <header className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="break-words font-display text-2xl">{current.title}</h2>
                      <div className="mt-1 flex flex-wrap gap-2">
                        <span className="tag">{current.area}</span>
                        <span className="tag">{current.subject}</span>
                        {current.is_public && <span className="tag">Público</span>}
                      </div>
                    </div>
                    {isAuthor ? (
                      <button className="chip min-h-10" onClick={() => setEditing("edit")}>Editar</button>
                    ) : (
                      <button className="chip min-h-10" onClick={() => void fork()}>Copiar para minha conta</button>
                    )}
                  </header>
                  <MarkdownView content={current.content} />
                </article>
              ) : (
                <p className="py-8 text-center text-muted-foreground">
                  Nenhum resumo para este filtro ainda. Crie o primeiro em “+ Novo resumo”.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {!loading && tab === "flashcards" && (
        <div className="space-y-3">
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
        </div>
      )}

      {!loading && tab === "questoes" && (
        <div className="paper-card space-y-3 p-4">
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
        </div>
      )}
    </div>
  );
}
