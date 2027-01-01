import { useEffect, useMemo, useRef, useState } from "react";
import { CheckSquare, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { changeSelectedIds } from "@/lib/flashcard-bulk";
import { ankiDeckLeafName } from "@/lib/anki-deck-name";
import { AREA_ONLY_SUBJECT, materialLinkCatalog } from "@/lib/study-material-link";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import {
  readBulkDecks,
  executeBulkDecks,
  type BulkDeck,
  type BulkDeckOperation,
} from "@/lib/flashcard-deck-bulk";
import { refreshFlashcards } from "@/lib/flashcards";
import { trackWebWrite } from "@/lib/web-release";

const format = (n: number) => n.toLocaleString("pt-BR");
const sorted = (v: Iterable<string>) => [...new Set(v)].sort((a, b) => a.localeCompare(b, "pt-BR"));
export function FlashcardDeckBulkManager({
  owner,
  onClose,
}: {
  owner: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<BulkDeck[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [filterArea, setFilterArea] = useState("");
  const [filterSubject, setFilterSubject] = useState("");
  const [limit, setLimit] = useState(50);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [area, setArea] = useState("");
  const [subject, setSubject] = useState("");
  const [shortTitle, setShortTitle] = useState(false);
  const [changeDescription, setChangeDescription] = useState(false);
  const [description, setDescription] = useState("");
  const [snapshot, setSnapshot] = useState<{ rows: BulkDeck[]; op: BulkDeckOperation } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stopping, setStopping] = useState(false);
  const request = useRef<AbortController | null>(null);
  const stop = useRef(false);
  const catalog = useStudyMaterialCatalog();
  const topics = useMemo(() => materialLinkCatalog(catalog.facets), [catalog.facets]);
  async function load(preserveStatus = false) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setReady(false);
    if (!preserveStatus) setError("");
    try {
      const data = await readBulkDecks(owner, controller.signal);
      if (!controller.signal.aborted) {
        setRows(data);
        setSelected(new Set());
        setReady(true);
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "Falha ao carregar.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    void load();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [owner]);
  const filtered = useMemo(
    () =>
      rows.filter(
        (d) =>
          (!filterArea || d.area === filterArea) &&
          (!filterSubject || d.subject === filterSubject) &&
          (!q.trim() ||
            (d.name + " " + d.area + " " + d.subject)
              .toLocaleLowerCase("pt-BR")
              .includes(q.trim().toLocaleLowerCase("pt-BR"))),
      ),
    [rows, q, filterArea, filterSubject],
  );
  const visible = filtered.slice(0, limit);
  const chosen = filtered.filter((d) => selected.has(d.id));
  const ids = (ds: BulkDeck[]) => ds.map((d) => d.id);
  const select = (ds: BulkDeck[], value: boolean) =>
    setSelected((prev) => changeSelectedIds(prev, ids(ds), value));
  function plan(kind: "edit" | "delete") {
    if (!chosen.length || busy) return;
    if (kind === "delete") {
      setSnapshot({ rows: chosen, op: { kind } });
      return;
    }
    if (
      area &&
      (!subject ||
        !topics.has(area) ||
        (subject !== AREA_ONLY_SUBJECT && !topics.get(area)?.has(subject)))
    ) {
      setError("Escolha um assunto existente ou Somente a área.");
      return;
    }
    if (!area && !shortTitle && !changeDescription) {
      setError("Escolha pelo menos uma alteração.");
      return;
    }
    setError("");
    setSnapshot({
      rows: chosen,
      op: {
        kind,
        edit: {
          ...(area ? { classification: { area, subject } } : {}),
          shortTitle,
          ...(changeDescription ? { description: description.trim() || null } : {}),
        },
      },
    });
  }
  async function apply() {
    if (!snapshot || request.current) return;
    const current = snapshot,
      controller = new AbortController();
    request.current = controller;
    stop.current = false;
    setBusy(true);
    setProgress(0);
    setStopping(false);
    setError("");
    setNotice("");
    try {
      const task = executeBulkDecks(owner, current.rows, current.op, {
        signal: controller.signal,
        stop: () => stop.current,
        progress: setProgress,
      });
      trackWebWrite(task);
      const result = await task;
      if (controller.signal.aborted) return;
      setSnapshot(null);
      const done = new Set(result.confirmed);
      setSelected((prev) => new Set([...prev].filter((id) => !done.has(id))));
      setNotice(
        `${format(result.confirmed.length)} de ${format(current.rows.length)} baralhos confirmados.`,
      );
      if (result.error) setError(result.error);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "Operação não confirmada.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
        setStopping(false);
        if (!controller.signal.aborted) {
          await load(true);
          await refreshFlashcards();
        }
      }
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="flex max-h-[90dvh] w-[calc(100%_-_1.5rem)] max-w-3xl flex-col gap-4 overflow-hidden">
        <DialogHeader>
          <DialogTitle>Gerenciar baralhos</DialogTitle>
          <DialogDescription>
            Selecione seus baralhos privados para editar ou excluir em lote.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          <fieldset disabled={loading || busy} className="grid gap-2 sm:grid-cols-3">
            <label className="grid gap-1 text-sm">
              Buscar
              <div className="relative">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  className="field pl-9"
                  value={q}
                  placeholder="Nome do baralho…"
                  onChange={(e) => {
                    setQ(e.target.value);
                    setLimit(50);
                    setSelected(new Set());
                  }}
                />
              </div>
            </label>
            <label className="grid gap-1 text-sm">
              Área
              <select
                className="field"
                value={filterArea}
                onChange={(e) => {
                  setFilterArea(e.target.value);
                  setFilterSubject("");
                  setLimit(50);
                  setSelected(new Set());
                }}
              >
                <option value="">Todas</option>
                {sorted(rows.map((d) => d.area)).map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Assunto
              <select
                className="field"
                value={filterSubject}
                onChange={(e) => {
                  setFilterSubject(e.target.value);
                  setLimit(50);
                  setSelected(new Set());
                }}
              >
                <option value="">Todos</option>
                {sorted(
                  rows.filter((d) => !filterArea || d.area === filterArea).map((d) => d.subject),
                ).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </fieldset>
          {loading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Carregando baralhos…
            </p>
          ) : (
            ready && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="mr-auto font-medium">
                    {format(filtered.length)} encontrados · {format(chosen.length)} selecionados
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || !visible.length}
                    onClick={() => select(visible, true)}
                  >
                    Selecionar visíveis
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || !filtered.length}
                    onClick={() => select(filtered, true)}
                  >
                    Selecionar todos
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || !selected.size}
                    onClick={() => setSelected(new Set())}
                  >
                    Limpar
                  </Button>
                </div>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-border">
                  {visible.length ? (
                    visible.map((d) => (
                      <label
                        key={d.id}
                        className="flex min-w-0 cursor-pointer items-start gap-3 border-b border-border px-3 py-2 last:border-b-0"
                      >
                        <input
                          type="checkbox"
                          className="mt-1 size-4 shrink-0 accent-primary"
                          checked={selected.has(d.id)}
                          disabled={busy}
                          onChange={(e) => select([d], e.target.checked)}
                          aria-label={`Selecionar ${d.name}`}
                        />
                        <span className="min-w-0">
                          <span className="block break-words font-medium" title={d.name}>
                            {ankiDeckLeafName(d.name)}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {d.area} · {d.subject}
                          </span>
                        </span>
                      </label>
                    ))
                  ) : (
                    <p className="p-3 text-sm text-muted-foreground">Nenhum baralho encontrado.</p>
                  )}
                  {visible.length < filtered.length && (
                    <Button
                      className="m-2"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => setLimit((v) => v + 50)}
                    >
                      Mostrar mais
                    </Button>
                  )}
                </div>
                <section className="rounded-lg border border-border p-3 space-y-3">
                  <h3 className="flex items-center gap-2 font-semibold text-sm">
                    <CheckSquare className="size-4 text-primary-text" /> Alterar dados dos baralhos
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    As alterações não modificam os cartões, suas imagens ou o histórico de estudo. A
                    classificação dos cartões permanece intacta.
                  </p>
                  <fieldset disabled={busy || !chosen.length} className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-sm">
                      Nova área
                      <select
                        className="field"
                        value={area}
                        onChange={(e) => {
                          setArea(e.target.value);
                          setSubject("");
                        }}
                      >
                        <option value="">Manter atual</option>
                        {sorted(topics.keys()).map((a) => (
                          <option key={a}>{a}</option>
                        ))}
                      </select>
                    </label>
                    <label className="grid gap-1 text-sm">
                      Novo assunto
                      <select
                        className="field"
                        disabled={!area}
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                      >
                        <option value="">Selecione</option>
                        <option value={AREA_ONLY_SUBJECT}>Somente a área</option>
                        {sorted(topics.get(area) ?? []).map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={shortTitle}
                        onChange={(e) => setShortTitle(e.target.checked)}
                      />{" "}
                      Manter somente o título específico
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={changeDescription}
                        onChange={(e) => setChangeDescription(e.target.checked)}
                      />{" "}
                      Alterar descrição
                    </label>
                    {changeDescription && (
                      <label className="grid gap-1 text-sm sm:col-span-2">
                        Nova descrição (vazio para limpar)
                        <textarea
                          className="field"
                          rows={2}
                          maxLength={2000}
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                        />
                      </label>
                    )}
                  </fieldset>
                </section>
              </>
            )
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm text-muted-foreground">
              {notice}
            </p>
          )}
          {!loading && !ready && (
            <Button variant="outline" onClick={() => void load()}>
              Tentar novamente
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <Button
            variant="outline"
            className="text-destructive"
            disabled={busy || !ready || !chosen.length}
            onClick={() => plan("delete")}
          >
            <Trash2 className="size-4" /> Excluir selecionados
          </Button>
          <Button
            disabled={
              busy || !ready || !chosen.length || (!area && !shortTitle && !changeDescription)
            }
            onClick={() => plan("edit")}
          >
            Aplicar alterações
          </Button>
        </div>
        <AlertDialog
          open={!!snapshot}
          onOpenChange={(open) => {
            if (!open && !busy) setSnapshot(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {snapshot?.op.kind === "delete" ? "Excluir baralhos?" : "Confirmar alterações"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {snapshot?.op.kind === "delete"
                  ? `Você está prestes a excluir permanentemente ${format(snapshot.rows.length)} baralhos privados, incluindo TODOS os cartões, imagens associadas e histórico de estudo desses baralhos. Esta ação não pode ser desfeita.`
                  : `${format(snapshot?.rows.length ?? 0)} baralhos selecionados serão atualizados. Cartões e histórico permanecerão intactos.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            {busy && (
              <p role="status" className="text-sm">
                {format(progress)} / {format(snapshot?.rows.length ?? 0)} confirmados
              </p>
            )}
            <AlertDialogFooter>
              {busy ? (
                <Button
                  variant="outline"
                  disabled={stopping}
                  onClick={() => {
                    stop.current = true;
                    setStopping(true);
                  }}
                >
                  Parar após o lote atual
                </Button>
              ) : (
                <>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <Button
                    variant={snapshot?.op.kind === "delete" ? "destructive" : "default"}
                    onClick={() => void apply()}
                  >
                    {snapshot?.op.kind === "delete"
                      ? "Excluir definitivamente"
                      : "Confirmar alterações"}
                  </Button>
                </>
              )}
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
