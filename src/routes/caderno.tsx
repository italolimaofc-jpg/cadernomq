import { LoadingBlock } from "@/components/ui/skeleton";
import { EditorialPageHeading } from "@/components/EditorialPageHeading";
import { isNativeShell } from "@/lib/platform";
import { createFileRoute, Link, useElementScrollRestoration } from "@tanstack/react-router";
import { ArrowUpRight, Pencil, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { notebookGalleryCardClass, notebookGalleryGridClass, notebookGalleryTitleClass, SavedNotebookCover } from "@/components/NotebookCover";
import { NotebookDialog } from "@/components/NotebookDialog";
import { StudyIconBadge, StudyIconPicker, useStudyIcons } from "@/components/StudyIconPicker";
import type { StudyIconTarget } from "@/lib/study-icons";
import { Button } from "@/components/ui/button";
import { notebookSearch, questionCountLabel, useNotebookGallery, type NotebookSummary } from "@/lib/notebooks";
import { useSession } from "@/lib/store";
import { cn } from "@/lib/utils";

declare module "@tanstack/history" {
  interface HistoryState {
    fromNotebookGallery?: boolean;
  }
}

export const Route = createFileRoute("/caderno")({
  head: () => ({ meta: [{ title: "Meus cadernos — Caderno" }] }),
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
    <div className="mx-auto min-w-0 max-w-6xl space-y-5 notebook-shelf">
      <header className="editorial-shelf-header flex flex-wrap items-center justify-between gap-3">
        {isNativeShell ? <h1 className="study-title">Cadernos</h1> : <EditorialPageHeading kicker="Acervo pessoal" title="Cadernos" description="Reúna seus estudos e organize as questões que deseja consultar novamente." art="espiral" />}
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
      {notebooks ? (
        notebooks.length || isNativeShell ? <NotebookCards uid={uid} notebooks={notebooks} /> :
        <div className="status-panel editorial-notebook-empty">
          <img src={term ? "/editorial/a2/busca.svg" : "/editorial/a2/espiral.svg"} className="editorial-empty-art" alt="" width={144} height={144} />
          <p role="status">{term ? "Nenhum caderno corresponde à busca." : "Você ainda não tem cadernos."}</p>
          {term ? <Button type="button" variant="outline" onClick={() => void navigate({ search: {}, replace: true, resetScroll: false })}>Limpar busca</Button> :
            <Button type="button" variant="outline" className="editorial-new-notebook" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" /> Novo caderno
            </Button>}
        </div>
      ) :
        query.isError ? <div className="status-panel space-y-2">
          <p role="alert">Não foi possível carregar os cadernos da sua conta.</p>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => void query.refetch()}>Tentar novamente</Button>
        </div> : <LoadingBlock kind="notebooks" label="Carregando seus cadernos…" />}
      <Link to="/comunidade" className="web-only flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card p-5 hover:border-ring">
        <span className="study-section-title">Explorar cadernos da comunidade</span>
        <span className="inline-flex items-center gap-2 text-sm text-primary-text">Ver materiais compartilhados <ArrowUpRight aria-hidden="true" /></span>
      </Link>
      {creating && <NotebookDialog userId={uid} mode="create" onClose={() => setCreating(false)} />}
    </div>
  );
}

export function NotebookCards({ uid, notebooks }: { uid: string; notebooks: NotebookSummary[] }) {
  // Restore after the grid mounts, even when the gallery query had to reload.
  const position = useElementScrollRestoration({ getElement: () => typeof window === "undefined" ? null : window });
  const x = position?.scrollX;
  const y = position?.scrollY;
  const preferences = useStudyIcons(uid);
  const [iconTarget, setIconTarget] = useState<StudyIconTarget | null>(null);
  const [editing, setEditing] = useState<NotebookSummary | null>(null);
  useEffect(() => {
    if (x !== undefined && y !== undefined) window.scrollTo({ left: x, top: y, behavior: "instant" });
  }, [x, y]);

  if (!notebooks.length) return <p role="status" className="status-panel">Nenhum caderno encontrado.</p>;
  return (
    <>
    <ul className={notebookGalleryGridClass}>
      {notebooks.map(notebook => {
        const target = { notebookId: notebook.id, title: notebook.name };
        const icon = preferences.resolve(target);
        return <li key={notebook.id} className="group/notebook relative min-w-0">
        <Link to="/caderno/$id" params={{ id: notebook.id }} state={{ fromNotebookGallery: true }}
          className={cn(notebookGalleryCardClass, "group flex h-full min-w-0 flex-col focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:active:translate-y-px")}>
          <SavedNotebookCover userId={uid} id={notebook.id} revision={notebook.coverRevision}
            isDefault={notebook.isDefault} variant="gallery" />
          <div className="flex flex-1 flex-col gap-2.5 p-3 sm:p-4">
            <h2 className={notebookGalleryTitleClass}>{notebook.name}</h2>
            <div className="mt-auto flex items-end justify-between gap-1.5">
              <p className="min-w-0 text-sm text-muted-foreground">{questionCountLabel(notebook.questionCount)}</p>
              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-hover:text-primary-text group-focus-visible:text-primary-text" />
            </div>
          </div>
        </Link>
        <Button type="button" variant="outline" size="icon"
          className="absolute right-2 top-2 size-11 rounded-xl bg-card/95 opacity-0 transition-opacity group-hover/notebook:opacity-100 group-focus-within/notebook:opacity-100 [@media(pointer:coarse)]:opacity-100"
          aria-label={"Editar caderno " + notebook.name} title="Editar caderno" aria-haspopup="dialog"
          onClick={() => setEditing(notebook)}>
          <Pencil aria-hidden="true" className="text-primary-text" />
        </Button>
        <Button type="button" variant="outline" size="icon"
          className={cn("absolute left-2 top-2 size-11 rounded-xl bg-card/95 p-0 transition-opacity group-hover/notebook:opacity-100 group-focus-within/notebook:opacity-100 [@media(pointer:coarse)]:opacity-100",
            icon === "book" && "opacity-0")}
          aria-label={"Alterar ícone do caderno " + notebook.name} title="Alterar ícone" aria-haspopup="dialog"
          onClick={() => setIconTarget(target)}>
          <StudyIconBadge id={icon} className="bg-transparent" />
        </Button>
      </li>})}
    </ul>
    {editing && <NotebookDialog userId={uid} notebook={editing} mode="edit" onClose={() => setEditing(null)} />}
    {iconTarget && <StudyIconPicker target={iconTarget} current={preferences.resolve(iconTarget)}
      onSave={next => preferences.update(iconTarget, next)} onClose={() => setIconTarget(null)} />}
    </>
  );
}
