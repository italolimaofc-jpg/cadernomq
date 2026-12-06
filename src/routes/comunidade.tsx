import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Copy, Eye } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SummaryReader } from "@/components/SummaryReader";
import { SummaryWorkspace } from "@/components/SummaryWorkspace";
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
  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Comunidade</h1>
        <p className="mt-2 text-sm text-muted-foreground">Resumos e baralhos compartilhados por outros estudantes.</p>
      </div>
      <div className="grid grid-cols-2 gap-2" role="tablist">
        {(["summary", "deck"] as const).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={`min-h-11 border-b-2 px-2 text-sm ${tab === k ? "border-ring font-semibold text-foreground" : "border-border text-muted-foreground"}`}
            onClick={() => {
              setTab(k);
              setArea("");
              setSubject("");
            }}
          >
            {k === "summary" ? "Resumos da Comunidade" : "Baralhos da Comunidade"}
          </button>
        ))}
      </div>
      <div className="paper-card grid gap-2 p-3 sm:grid-cols-3">
        <input
          className={sel}
          aria-label="Buscar na comunidade"
          placeholder="Buscar…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className={sel}
          aria-label="Área"
          value={area}
          onChange={(e) => {
            setArea(e.target.value);
            setSubject("");
          }}
        >
          <option value="">Todas as áreas</option>{areas.map((a) => <option key={a}>{a}</option>)}
        </select>
        <select
          className={sel}
          aria-label="Assunto"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
        >
          <option value="">Todos os assuntos</option>{subjects.map((a) => <option key={a}>{a}</option>)}
        </select>
      </div>
      {loading ? (
        <p className="status-panel">Carregando…</p>
      ) : !shown.length ? (
        <p className="status-panel">Nada compartilhado por aqui ainda.</p>
      ) : (
        <ul className="paper-card divide-y divide-border">
          {shown.map(i => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <h2 className="break-words font-display text-xl">{i.title}</h2>
                <p className="text-xs text-muted-foreground">{authors[i.user_id] ?? "Estudante"} · {i.area} · {i.subject}{i.copies !== null ? ` · ${i.copies} cópia${i.copies === 1 ? "" : "s"}` : ""}</p>
                {i.extra && <p className="mt-1 line-clamp-2 break-words text-sm text-muted-foreground">{i.extra}</p>}
              </div>
              <div className="flex min-w-0 flex-wrap gap-2">
                {i.kind === "summary" && (
                  <Button type="button" variant="outline" className="min-h-11" aria-haspopup="dialog"
                    aria-label={`Ver prévia de ${i.title}`} onClick={event => openPreview(i, event.currentTarget)}>
                    <Eye aria-hidden="true" /> Ver prévia
                  </Button>
                )}
                <Button type="button" className="min-h-11" disabled={busy !== null} onClick={() => void fork(i)}>
                  <Copy aria-hidden="true" />
                  {busy === i.id ? "Copiando…" : "Copiar para meu caderno"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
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
