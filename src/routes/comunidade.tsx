import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Copy, Eye, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SummaryReader } from "@/components/SummaryReader";
import { SummaryWorkspace } from "@/components/SummaryWorkspace";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { summaryExcerpt } from "@/lib/summary-content";

export const Route = createFileRoute("/comunidade")({
  head: () => ({
    meta: [
      { title: "Comunidade — Caderno de Questões" },
      { name: "description", content: "Resumos e baralhos compartilhados pela comunidade." },
      { property: "og:title", content: "Comunidade — Caderno de Questões" },
      { property: "og:description", content: "Resumos e baralhos compartilhados pela comunidade." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CommunityPage,
});

type ItemInfo = { id: string; title: string; area: string; subject: string; user_id: string; extra: string };
type PublicSummary = ItemInfo & { kind: "summary"; content: string; copies: null };
type Item = PublicSummary | (ItemInfo & { kind: "deck"; copies: number | null });

function CommunityPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"summary" | "deck">("summary");
  const [items, setItems] = useState<Item[]>([]);
  const [authors, setAuthors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [area, setArea] = useState("");
  const [subject, setSubject] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const copying = useRef(false);
  const [preview, setPreview] = useState<PublicSummary | null>(null);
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
    void (async () => {
      const [s, d] = await Promise.all([
        supabase.from("summaries").select("id,title,area,subject,user_id,content").eq("is_public", true).order("created_at", { ascending: false }).limit(300),
        supabase.from("flashcard_decks").select("id,name,description,area,subject,user_id,copies_count").eq("is_public", true).order("created_at", { ascending: false }).limit(300),
      ]);
      const list: Item[] = [
        ...(s.data ?? []).map((x) => ({ id: x.id, kind: "summary" as const, title: x.title, area: x.area, subject: x.subject, user_id: x.user_id, copies: null, content: x.content, extra: summaryExcerpt(x.content) })),
        ...(d.data ?? []).map((x) => ({ id: x.id, kind: "deck" as const, title: x.name, area: x.area, subject: x.subject, user_id: x.user_id, copies: x.copies_count, extra: x.description ?? "" })),
      ];
      setItems(list);
      const ids = [...new Set(list.map((i) => i.user_id))];
      if (ids.length) {
        const { data } = await supabase.rpc("community_authors", { p_ids: ids });
        setAuthors(Object.fromEntries((data ?? []).map((a) => [a.id, a.display_name ?? "Estudante"])));
      }
      setLoading(false);
    })();
  }, []);

  const ofTab = items.filter((i) => i.kind === tab);
  const areas = useMemo(() => [...new Set(ofTab.map((i) => i.area))].sort(), [ofTab]);
  const subjects = useMemo(() => [...new Set(ofTab.filter((i) => !area || i.area === area).map((i) => i.subject))].sort(), [ofTab, area]);
  const term = q.trim().toLowerCase();
  const shown = ofTab.filter((i) => (!area || i.area === area) && (!subject || i.subject === subject) && (!term || `${i.title} ${i.extra}`.toLowerCase().includes(term)));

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

  const sel = "field text-sm";
  const filtered = !!(term || area || subject);
  function selectTab(value: string) {
    if (value === tab || (value !== "summary" && value !== "deck")) return;
    setTab(value);
    setArea("");
    setSubject("");
  }

  return (
    <div className="mx-auto min-w-0 max-w-5xl space-y-5">
      <header className="border-b border-border pb-4">
        <h1 className="study-title">Comunidade</h1>
        <p className="mt-2 text-muted-foreground">Resumos e baralhos compartilhados por outros estudantes.</p>
      </header>

      <Tabs value={tab} onValueChange={selectTab} className="space-y-4">
        <TabsList className="grid w-full grid-cols-2 overflow-visible sm:flex" aria-label="Materiais da comunidade">
          {(["summary", "deck"] as const).map((kind) => (
            <TabsTrigger key={kind} value={kind} onClick={() => selectTab(kind)}
              className="min-w-0 whitespace-normal px-2 sm:px-4">
              {kind === "summary" ? "Resumos da Comunidade" : "Baralhos da Comunidade"}
            </TabsTrigger>
          ))}
        </TabsList>
        <div role="group" aria-label="Filtrar materiais" className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="relative col-span-2 min-w-0 sm:col-span-1">
            <Search className="pointer-events-none absolute start-3 top-3.5 size-4 text-muted-foreground" aria-hidden="true" />
            <input ref={searchInput} className={`${sel} ps-9`} aria-label="Buscar na comunidade"
              placeholder={tab === "summary" ? "Buscar resumos…" : "Buscar baralhos…"}
              value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className={sel} aria-label="Área" value={area} onChange={(e) => {
            setArea(e.target.value);
            setSubject("");
          }}>
            <option value="">Todas as áreas</option>{areas.map((value) => <option key={value}>{value}</option>)}
          </select>
          <select className={sel} aria-label="Assunto" value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="">Todos os assuntos</option>{subjects.map((value) => <option key={value}>{value}</option>)}
          </select>
        </div>
        <TabsContent value={tab} className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <p role="status" className="text-sm text-muted-foreground">
              {loading ? "Carregando materiais…" : `${shown.length} ${shown.length === 1 ? "resultado" : "resultados"}`}
            </p>
            {filtered && <button type="button" className="quiet-action underline underline-offset-4" onClick={() => {
              searchInput.current?.focus();
              setQ("");
              setArea("");
              setSubject("");
            }}>Limpar filtros</button>}
          </div>
          {!loading && (!shown.length ? (
            <p className="border-y border-border py-5 text-muted-foreground">
              {filtered ? "Nenhum material corresponde aos filtros." : "Ainda não há materiais compartilhados nesta aba."}
            </p>
          ) : (
            <ul className="divide-y divide-border border-y border-border">
              {shown.map((item) => (
                <li key={item.id} className="grid min-w-0 gap-3 py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                  <div className="min-w-0">
                    <h2 className="break-words font-display text-xl font-semibold">{item.title}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {authors[item.user_id] ?? "Estudante"} · {item.area} · {item.subject}
                      {item.copies !== null ? ` · ${item.copies} ${item.copies === 1 ? "cópia" : "cópias"}` : ""}
                    </p>
                    {item.extra && <p className="mt-2 line-clamp-2 max-w-prose break-words text-sm text-muted-foreground">{item.extra}</p>}
                  </div>
                  <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
                    {item.kind === "summary" && (
                      <Button type="button" variant="outline" className="min-h-11" aria-haspopup="dialog"
                        aria-label={`Ver prévia de ${item.title}`} onClick={(event) => openPreview(item, event.currentTarget)}>
                        <Eye aria-hidden="true" /> Ver prévia
                      </Button>
                    )}
                    <Button type="button" variant={item.kind === "summary" ? "ghost" : "outline"} className="min-h-11"
                      disabled={busy !== null} onClick={() => void fork(item)}>
                      <Copy aria-hidden="true" /> {busy === item.id ? "Copiando…" : "Copiar para meu caderno"}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ))}
        </TabsContent>
      </Tabs>
      <SummaryWorkspace
        open={!!preview}
        title={preview?.title ?? "Prévia do resumo"}
        description="Prévia do resumo da Comunidade. Ler não copia o resumo para sua conta."
        fullscreen={fullscreen}
        onFullscreenChange={setFullscreen}
        outlineOpen={outlineOpen}
        onOutlineChange={setOutlineOpen}
        onClose={() => setPreview(null)}
        onRestoreFocus={() => previewOpener.current?.focus({ preventScroll: true })}
        actions={preview && (
          <Button type="button" className="min-h-11" disabled={busy !== null}
            aria-label="Copiar para meu caderno" onClick={() => void fork(preview)}>
            <Copy aria-hidden="true" />
            {busy === preview.id ? "Copiando…" : <><span className="sm:hidden">Copiar</span><span className="hidden sm:inline">Copiar para meu caderno</span></>}
          </Button>
        )}
      >
        {preview && (
          <>
            <p className="mb-4 break-words text-xs text-muted-foreground">
              Prévia · {authors[preview.user_id] ?? "Estudante"} · {preview.area} · {preview.subject}
            </p>
            <SummaryReader content={preview.content} fullWidth={fullscreen} />
          </>
        )}
      </SummaryWorkspace>
    </div>
  );
}
