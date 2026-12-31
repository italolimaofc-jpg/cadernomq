import { LoadingBlock } from "@/components/ui/skeleton";
import * as Dialog from "@radix-ui/react-dialog";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  ChevronRight,
  LockKeyhole,
  MessageSquare,
  Pencil,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { registerNativeBack } from "@/lib/native-back";
import {
  MAX_COMMENT_BODY,
  rangeForSummaryAnchor,
  type SummaryCommentAnchor,
} from "@/lib/summary-comment-anchor";
import type { SummaryComment } from "@/lib/summary-comments";
import { QuestionToCard } from "./QuestionToCard";

export type CommentJump = { id: string; request: number };
export type CommentReaderOptions = {
  notes: readonly SummaryComment[];
  create: (
    anchor: SummaryCommentAnchor,
    body: string,
    id: string,
  ) => Promise<SummaryComment>;
  open: (id: string) => void;
  onResolved: (ids: string[]) => void;
  jump: CommentJump | null;
  area: string;
  subject: string;
};
type Mark = {
  id: string;
  lines: { left: number; top: number; width: number }[];
  marker: number;
};

export function SummaryCommentMarks({
  reader,
  root,
  options,
  layout,
}: {
  reader: RefObject<HTMLDivElement | null>;
  root: RefObject<HTMLDivElement | null>;
  options: CommentReaderOptions;
  layout: unknown;
}) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const { notes, onResolved, jump, open } = options;
  useEffect(() => {
    const prose = reader.current,
      frame = root.current;
    if (!prose || !frame) return;
    let raf = 0;
    function measure() {
      if (!prose || !frame) return;
      const bounds = frame.getBoundingClientRect();
      const next: Mark[] = [];
      const resolved: string[] = [];
      for (const note of notes) {
        const range = rangeForSummaryAnchor(prose, note);
        if (!range) continue;
        resolved.push(note.id);
        const lines = [...range.getClientRects()]
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({
            left: r.left - bounds.left,
            top: r.bottom - bounds.top - 1,
            width: r.width,
          }));
        if (lines.length)
          next.push({
            id: note.id,
            lines,
            marker: Math.max(0, lines[0]!.top - 22),
          });
      }
      // Keep closely spaced comments keyboard- and pointer-accessible.
      next.sort((a, b) => a.marker - b.marker);
      next.forEach((m, i) => {
        if (i)
          m.marker = Math.max(
            m.marker,
            next[i - 1]!.marker +
              (window.matchMedia("(pointer: coarse), (max-width: 767px)")
                .matches
                ? 46
                : 32),
          );
      });
      setMarks(next);
      onResolved(resolved);
    }
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    measure();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(prose);
    window.addEventListener("resize", update);
    prose.addEventListener("load", update, true);
    prose.addEventListener("scroll", update, true);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", update);
      prose.removeEventListener("load", update, true);
      prose.removeEventListener("scroll", update, true);
    };
  }, [notes, onResolved, reader, root, layout]);
  useEffect(() => {
    if (!jump || !reader.current) return;
    const note = notes.find((n) => n.id === jump.id);
    const range = note && rangeForSummaryAnchor(reader.current, note);
    if (!range) return;
    const element = range.startContainer.parentElement;
    element?.scrollIntoView?.({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }, [jump, notes, reader]);
  return (
    <div className="summary-comment-marks" aria-label="Trechos comentados">
      {marks.map((mark) => (
        <div key={mark.id}>
          {mark.lines.map((line, i) => (
            <span
              key={i}
              className="summary-comment-underline"
              style={{ left: line.left, top: line.top, width: line.width }}
              aria-hidden="true"
            />
          ))}
          <button
            type="button"
            className="summary-comment-marker"
            style={{ top: mark.marker }}
            title="Abrir comentário"
            aria-label={
              "Abrir comentário: " +
              (notes.find((n) => n.id === mark.id)?.quote.slice(0, 100) ?? "")
            }
            onClick={() => open(mark.id)}
          >
            <MessageSquare size={15} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function SummaryCommentComposer({
  anchor,
  create,
  onClose,
  onSaved,
}: {
  anchor: SummaryCommentAnchor;
  create: CommentReaderOptions["create"];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [body, setBody] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [id] = useState(() => crypto.randomUUID());
  const close = useCallback(() => {
    if (!inFlight.current) onClose();
  }, [onClose]);
  useEffect(() => registerNativeBack(close), [close]);
  async function save() {
    if (!body.trim() || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(false);
    try {
      const note = await create(anchor, body, id);
      onSaved(note.id);
    } catch {
      setError(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[109] bg-background/60" />
        <Dialog.Content
          className="summary-note-composer fixed z-[110] border border-border bg-popover text-foreground shadow-2xl"
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <header className="flex items-center justify-between gap-2">
            <Dialog.Title className="flex items-center gap-2 font-semibold">
              <MessageSquare className="text-primary-text" size={18} /> Novo
              comentário
            </Dialog.Title>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Fechar comentário"
              disabled={busy}
              onClick={close}
            >
              <X />
            </Button>
          </header>
          <Dialog.Description className="flex items-center gap-2 text-xs text-muted-foreground">
            <LockKeyhole size={14} /> Somente você pode ver esta anotação.
          </Dialog.Description>
          <blockquote className="summary-note-quote">{anchor.quote}</blockquote>
          <label className="grid gap-1 text-sm">
            Sua anotação
            <textarea
              autoFocus
              className="field min-h-24 resize-y"
              maxLength={MAX_COMMENT_BODY}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={busy}
              placeholder="Escreva o que deseja lembrar…"
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              Não foi possível salvar. Seu texto foi mantido; tente novamente.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={close}>
              Cancelar
            </Button>
            <Button disabled={busy || !body.trim()} onClick={() => void save()}>
              {busy ? "Salvando…" : "Salvar comentário"}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SummaryReadingFlashcard({
  quote,
  area,
  subject,
  close,
}: {
  quote: string;
  area: string;
  subject: string;
  close: () => void;
}) {
  useEffect(() => registerNativeBack(close), [close]);
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[109] bg-background/80" />
        <Dialog.Content
          className="fixed inset-x-2 top-1/2 z-[110] mx-auto max-h-[calc(100dvh-1rem)] max-w-xl -translate-y-1/2 space-y-3 overflow-auto rounded-xl border border-border bg-card p-4"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <Dialog.Title className="font-display text-xl">
            Criar flashcard
          </Dialog.Title>
          <Dialog.Description className="text-sm text-muted-foreground">
            Edite e salve no baralho de sua escolha.
          </Dialog.Description>
          <QuestionToCard
            sourceKind="resumo"
            src={{
              area,
              subject,
              statement: "",
              options: [],
              answer: "",
              explanation: quote,
            }}
            onClose={close}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SummaryCommentsPanel({
  notes,
  active,
  resolved,
  loading,
  failed,
  retry,
  close,
  jump,
  edit,
  remove,
}: {
  notes: readonly SummaryComment[];
  active: string | null;
  resolved: readonly string[] | null;
  loading: boolean;
  failed: boolean;
  retry: () => void;
  close: () => void;
  jump: (id: string) => void;
  edit: (id: string, body: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const gate = useRef(false);
  const [error, setError] = useState(false);
  const activeRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [active]);
  const normalized = search.trim().toLocaleLowerCase("pt-BR");
  const filtered = notes.filter(
    (n) =>
      n.id === active ||
      !normalized ||
      (n.quote + " " + n.body).toLocaleLowerCase("pt-BR").includes(normalized),
  );
  async function act(fn: () => Promise<void>) {
    if (gate.current) return;
    gate.current = true;
    setBusy(true);
    setError(false);
    try {
      await fn();
      setEditing(null);
      setDeleting(null);
    } catch {
      setError(true);
    } finally {
      gate.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="summary-comment-panel-inner flex h-full min-h-0 flex-col gap-3 p-4"
      aria-label="Comentários do resumo"
    >
      <div className="summary-note-handle" aria-hidden="true" />
      <header className="flex items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">
          Comentários{" "}
          <span className="tag text-primary-text">{notes.length}</span>
        </h3>
        <Button
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label="Fechar comentários"
          onClick={close}
        >
          <X />
        </Button>
      </header>
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <LockKeyhole size={14} /> Anotações privadas
      </p>
      <label className="flex items-center gap-2 rounded-lg border border-border px-3">
        <Search size={16} className="text-muted-foreground" />
        <input
          className="min-h-11 min-w-0 w-full bg-transparent text-sm"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar comentários"
          aria-label="Buscar comentários"
        />
      </label>
      {loading && (
        <LoadingBlock kind="messages" label="Carregando comentários…" />
      )}
      {failed && (
        <div role="alert" className="text-sm text-muted-foreground">
          Não foi possível carregar.{" "}
          <Button size="sm" variant="outline" onClick={retry}>
            Tentar novamente
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível salvar a alteração. Tente novamente.
        </p>
      )}
      {!loading && !failed && !notes.length && (
        <p className="text-sm text-muted-foreground">
          Selecione um trecho do resumo e toque em Comentar para começar.
        </p>
      )}
      {!!notes.length && !filtered.length && (
        <p className="text-sm text-muted-foreground">
          Nenhum comentário encontrado.
        </p>
      )}
      <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain">
        {filtered.map((note) => {
          const orphan = resolved !== null && !resolved.includes(note.id);
          return (
            <li
              key={note.id}
              ref={note.id === active ? activeRef : undefined}
              className={
                "rounded-xl border p-3 space-y-2 " +
                (note.id === active
                  ? "border-primary/60 bg-brand-wine/40"
                  : "border-border bg-card")
              }
            >
              <div className="flex items-center justify-between gap-1">
                <time
                  className="text-xs text-muted-foreground"
                  dateTime={note.updated_at}
                >
                  {new Date(note.updated_at).toLocaleDateString("pt-BR")}
                </time>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-10"
                    aria-label="Editar comentário"
                    disabled={busy}
                    onClick={() => {
                      setDeleting(null);
                      setEditing({ id: note.id, body: note.body });
                    }}
                  >
                    <Pencil size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-10"
                    aria-label="Excluir comentário"
                    disabled={busy}
                    onClick={() => {
                      setEditing(null);
                      setDeleting(note.id);
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              </div>
              <blockquote className="summary-note-quote">
                {note.quote}
              </blockquote>
              {orphan && (
                <p className="text-xs text-warning">
                  Trecho não localizado no resumo atual.
                </p>
              )}
              {editing?.id === note.id ? (
                <>
                  <textarea
                    aria-label="Editar anotação"
                    className="field min-h-24 resize-y"
                    maxLength={MAX_COMMENT_BODY}
                    value={editing.body}
                    disabled={busy}
                    onChange={(e) =>
                      setEditing({ ...editing, body: e.target.value })
                    }
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={busy || !editing.body.trim()}
                      onClick={() =>
                        void act(() => edit(note.id, editing.body))
                      }
                    >
                      Salvar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setEditing(null)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </>
              ) : (
                <p className="whitespace-pre-wrap break-words text-sm">
                  {note.body}
                </p>
              )}
              {deleting === note.id && (
                <div className="space-y-2 rounded-lg bg-muted p-2 text-sm">
                  <p>Excluir esta anotação? O resumo não será alterado.</p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void act(() => remove(note.id))}
                    >
                      Excluir
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setDeleting(null)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
              {!orphan && (
                <button
                  type="button"
                  onClick={() => jump(note.id)}
                  className="flex min-h-10 items-center gap-1 text-sm font-semibold text-primary-text"
                >
                  Ir para trecho <ChevronRight size={15} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
