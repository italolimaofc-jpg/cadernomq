import { createFileRoute, Link, useElementScrollRestoration } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { SavedNotebookCover } from "@/components/NotebookCover";
import { NotebookDialog } from "@/components/NotebookDialog";
import { Button } from "@/components/ui/button";
import { notebookSearch, questionCountLabel, useNotebookGallery, type NotebookSummary } from "@/lib/notebooks";
import { useSession } from "@/lib/store";

declare module "@tanstack/history" {
  interface HistoryState {
    fromNotebookGallery?: boolean;
  }
}

export const Route = createFileRoute("/caderno")({
  head: () => ({ meta: [{ title: "Caderno — Caderno de Questões" }] }),
  validateSearch: (search: Record<string, unknown>): { busca?: string } =>
    typeof search["busca"] === "string" ? { busca: search["busca"].slice(0, 60) } : {},
  component: Caderno,
});

function Caderno() {
  const uid = useSession().session?.user.id;
  return uid ? <NotebookGallery key={uid} uid={uid} /> : null;
}

function NotebookGallery({ uid }: { uid: string }) {
  const query = useNotebookGallery(uid);
  const { busca = "" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [creating, setCreating] = useState(false);
  const term = notebookSearch(busca);
  const notebooks = query.data?.filter(notebook => notebookSearch(notebook.name).includes(term));

  return (
    <div className="mx-auto min-w-0 max-w-6xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <h1 className="study-title">Caderno</h1>
        <Button type="button" className="min-h-11" onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" /> Novo caderno
        </Button>
      </header>
      <label className="block min-w-0 max-w-md space-y-1 text-sm">
        <span>Buscar cadernos</span>
        <input type="search" className="field w-full" placeholder="Título do caderno"
          maxLength={60} value={busca} onChange={event => {
            const value = event.target.value;
            void navigate({ search: value ? { busca: value } : {}, replace: true, resetScroll: false });
          }} />
      </label>
      {notebooks ? <NotebookCards uid={uid} notebooks={notebooks} /> :
        query.isError ? <div className="status-panel space-y-2">
          <p role="alert">Não foi possível carregar os cadernos da sua conta.</p>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => void query.refetch()}>Tentar novamente</Button>
        </div> : <p role="status" className="status-panel">Carregando seus cadernos…</p>}
      {creating && <NotebookDialog userId={uid} mode="create" onClose={() => setCreating(false)} />}
    </div>
  );
}

function NotebookCards({ uid, notebooks }: { uid: string; notebooks: NotebookSummary[] }) {
  // Restore after the grid mounts, even when the gallery query had to reload.
  const position = useElementScrollRestoration({ getElement: () => typeof window === "undefined" ? null : window });
  const x = position?.scrollX;
  const y = position?.scrollY;
  useEffect(() => {
    if (x !== undefined && y !== undefined) window.scrollTo({ left: x, top: y, behavior: "instant" });
  }, [x, y]);

  if (!notebooks.length) return <p role="status" className="status-panel">Nenhum caderno encontrado.</p>;
  return (
    <ul className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {notebooks.map(notebook => <li key={notebook.id} className="min-w-0">
        <Link to="/caderno/$id" params={{ id: notebook.id }} state={{ fromNotebookGallery: true }}
          className="block h-full min-w-0 overflow-hidden rounded-xl border border-border bg-card text-card-foreground transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <SavedNotebookCover userId={uid} id={notebook.id} revision={notebook.coverRevision} isDefault={notebook.isDefault} />
          <div className="space-y-1 p-3 sm:p-4">
            <h2 className="font-semibold [overflow-wrap:anywhere]">{notebook.name}</h2>
            <p className="text-sm text-muted-foreground">{questionCountLabel(notebook.questionCount)}</p>
          </div>
        </Link>
      </li>)}
    </ul>
  );
}
