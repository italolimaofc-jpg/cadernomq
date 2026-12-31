import { LoadingBlock } from "@/components/ui/skeleton";
import { MaterialVotes } from "@/components/MaterialVotes";
import { useCommunityVotes, type CommunityVotes } from "@/lib/community-votes";
import { ProfileAvatar } from "@/components/ProfileIdentity";
import { useNavigate } from "@tanstack/react-router";
import { Copy, Eye } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  NotebookCover,
  notebookGalleryCardClass,
  notebookGalleryGridClass,
  notebookGalleryTitleClass,
} from "@/components/NotebookCover";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  COMMUNITY_NOTEBOOK_PAGE_SIZE,
  useCommunityNotebookCover,
  useCommunityNotebookPreview,
  useCommunityNotebooks,
  useCopyCommunityNotebook,
  type CommunityNotebook,
} from "@/lib/notebook-community";
import { questionCountLabel } from "@/lib/notebooks";
import { cn } from "@/lib/utils";

export function CommunityNotebooks({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ title: "", page: 0 });
  const { title, page } = filters;
  const query = useCommunityNotebooks(userId, title, page);
  const votes = useCommunityVotes(
    userId,
    "notebook",
    query.data?.items.map((item) => item.id) ?? [],
  );
  const [preview, setPreview] = useState<CommunityNotebook | null>(null);
  const previewOpener = useRef<HTMLButtonElement>(null);
  const [copying, setCopying] = useState<string | null>(null);
  const pending = useRef(false);
  const copyNotebook = useCopyCommunityNotebook(userId);

  useEffect(() => {
    const term = search.trim();
    const timer = setTimeout(
      () =>
        setFilters((previous) => (previous.title === term ? previous : { title: term, page: 0 })),
      250,
    );
    return () => clearTimeout(timer);
  }, [search]);

  async function copy(id: string) {
    if (pending.current) return;
    pending.current = true;
    setCopying(id);
    try {
      const notebookId = await copyNotebook(id);
      toast.success("Cópia privada salva no seu Caderno.");
      setPreview(null);
      void navigate({ to: "/caderno/$id", params: { id: notebookId } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível copiar o caderno.");
      void query.refetch();
    } finally {
      pending.current = false;
      setCopying(null);
    }
  }

  const pages = Math.max(1, Math.ceil((query.data?.total ?? 0) / COMMUNITY_NOTEBOOK_PAGE_SIZE));

  return (
    <section aria-label="Cadernos publicados" className="min-w-0 space-y-4">
      <label className="block min-w-0 max-w-md space-y-1 text-sm">
        <span>Buscar cadernos da Comunidade</span>
        <input
          type="search"
          className="field w-full"
          placeholder="Título do caderno"
          maxLength={60}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      {query.isPending && (
        <LoadingBlock kind="notebooks" label="Carregando cadernos publicados…" />
      )}
      {query.isError && (
        <div role="alert" className="status-panel space-y-2">
          <p>Não foi possível carregar os cadernos publicados.</p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => void query.refetch()}
          >
            Tentar novamente
          </Button>
        </div>
      )}
      {query.data &&
        (query.data.items.length ? (
          <ul className={notebookGalleryGridClass}>
            {query.data.items.map((item) => (
              <CommunityNotebookCard
                key={item.id}
                userId={userId}
                item={item}
                copying={copying}
                votes={votes}
                onCopy={() => void copy(item.id)}
                onPreview={(trigger) => {
                  previewOpener.current = trigger;
                  setPreview(item);
                }}
              />
            ))}
          </ul>
        ) : (
          <p role="status" className="status-panel">
            {title ? "Nenhum caderno encontrado." : "Nenhum caderno publicado nesta página."}
          </p>
        ))}
      {query.data && (pages > 1 || page > 0) && (
        <nav
          className="flex flex-wrap items-center justify-between gap-2"
          aria-label="Páginas de cadernos publicados"
        >
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={page === 0}
            onClick={() => setFilters({ title, page: page - 1 })}
          >
            Anterior
          </Button>
          <span className="text-sm text-muted-foreground">Página {page + 1}</span>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={page + 1 >= pages}
            onClick={() => setFilters({ title, page: page + 1 })}
          >
            Próxima
          </Button>
        </nav>
      )}
      {preview && (
        <CommunityNotebookPreview
          userId={userId}
          item={preview}
          copying={copying}
          onCopy={() => void copy(preview.id)}
          onClose={() => setPreview(null)}
          onRestoreFocus={() => previewOpener.current?.focus()}
        />
      )}
    </section>
  );
}

function CommunityNotebookCard({
  userId,
  item,
  copying,
  votes,
  onCopy,
  onPreview,
}: {
  userId: string;
  item: CommunityNotebook;
  copying: string | null;
  votes: CommunityVotes;
  onCopy: () => void;
  onPreview: (button: HTMLButtonElement) => void;
}) {
  const cover = useCommunityNotebookCover(userId, item.id, item.hasCover);
  return (
    <li className="min-w-0">
      <article className={cn(notebookGalleryCardClass, "group flex h-full min-w-0 flex-col")}>
        <NotebookCover src={cover.data} variant="gallery" />
        <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">
          <div className="flex-1 space-y-2">
            <h2 className={notebookGalleryTitleClass}>{item.title}</h2>
            <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <span className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere] inline-flex gap-1.5 items-center">
                <ProfileAvatar name={item.author} path={item.avatar_path} className="size-6" />
                {item.author}
              </span>
              <span>{questionCountLabel(item.questionCount)}</span>
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-border pt-3">
            <MaterialVotes id={item.id} title={item.title} votes={votes} />
            <Button
              type="button"
              variant="outline"
              className="min-h-11 min-w-0 max-w-full whitespace-normal"
              aria-haspopup="dialog"
              aria-label={`Ver prévia de ${item.title}`}
              onClick={(event) => onPreview(event.currentTarget)}
            >
              <Eye aria-hidden="true" /> Ver prévia
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 min-w-0 max-w-full whitespace-normal border-ring/35 bg-accent text-left text-primary-text hover:border-ring hover:bg-accent hover:text-primary-text"
              disabled={copying !== null}
              onClick={onCopy}
            >
              <Copy aria-hidden="true" /> {copying === item.id ? "Copiando…" : "Copiar caderno"}
            </Button>
          </div>
        </div>
      </article>
    </li>
  );
}

function CommunityNotebookPreview({
  userId,
  item,
  copying,
  onCopy,
  onClose,
  onRestoreFocus,
}: {
  userId: string;
  item: CommunityNotebook;
  copying: string | null;
  onCopy: () => void;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const query = useCommunityNotebookPreview(userId, item.id);
  const preview = query.data;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="max-w-2xl"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {preview?.title ?? item.title}
          </DialogTitle>
          <DialogDescription>
            Prévia dos enunciados do Banco Público · {item.author}
          </DialogDescription>
        </DialogHeader>
        {query.isPending ? (
          <LoadingBlock kind="text" label="Carregando prévia…" />
        ) : query.isError ? (
          <div role="alert" className="space-y-2">
            <p>Não foi possível abrir a prévia.</p>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void query.refetch()}
            >
              Tentar novamente
            </Button>
          </div>
        ) : preview ? (
          <>
            <p className="text-sm text-muted-foreground">
              {questionCountLabel(preview.questionCount)}
              {preview.questionCount > preview.questions.length &&
                ` · Primeiras ${preview.questions.length} nesta prévia`}
            </p>
            {preview.questions.length ? (
              <ol className="list-decimal space-y-3 ps-5 text-sm">
                {preview.questions.map((statement, index) => (
                  <li key={index} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {statement}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">
                Este caderno foi publicado sem questões.
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                className="min-h-11"
                disabled={copying !== null}
                onClick={onCopy}
              >
                <Copy aria-hidden="true" />{" "}
                {copying === item.id ? "Copiando…" : "Copiar para meu Caderno"}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <p role="status">Caderno indisponível na Comunidade.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
