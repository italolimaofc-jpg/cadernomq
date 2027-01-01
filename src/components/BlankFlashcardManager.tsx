import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Trash2, CheckSquare } from "lucide-react";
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
import {
  readBlankFlashcards,
  deleteBlankFlashcards,
  changeSelectedIds,
  type BlankFlashcard,
} from "@/lib/flashcard-bulk";
import { refreshFlashcards } from "@/lib/flashcards";
import { ankiDeckLeafName } from "@/lib/anki-deck-name";
import { trackWebWrite } from "@/lib/web-release";

const PAGE = 50;
const fmt = (n: number) => n.toLocaleString("pt-BR");
export function BlankFlashcardManager({ owner, onClose }: { owner: string; onClose: () => void }) {
  const [rows, setRows] = useState<BlankFlashcard[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [loading, setLoading] = useState(true);
  const [scanned, setScanned] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const [snapshot, setSnapshot] = useState<BlankFlashcard[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const stopRequested = useRef(false);
  const [stopping, setStopping] = useState(false);
  const [confirmed, setConfirmed] = useState(0);
  const request = useRef<AbortController | null>(null);

  async function scan() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setReady(false);
    setError("");
    setNotice("");
    setScanned(0);
    setRows([]);
    setSelected(new Set());
    setLimit(PAGE);
    try {
      const result = await readBlankFlashcards(owner, {
        signal: controller.signal,
        onProgress: setScanned,
      });
      if (!controller.signal.aborted) {
        setRows(result);
        setReady(true);
      }
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : "Busca não concluída.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }
  useEffect(() => {
    void scan();
    return () => {
      request.current?.abort();
      request.current = null;
    };
    // only one read-only scan for each account
  }, [owner]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return term
      ? rows.filter((row) =>
          (row.deckName + " " + row.excerpt).toLocaleLowerCase("pt-BR").includes(term),
        )
      : rows;
  }, [rows, search]);
  const visible = filtered.slice(0, limit);
  const chosen = useMemo(
    () => filtered.filter((row) => selected.has(row.id)),
    [filtered, selected],
  );
  const deckCount = useMemo(() => new Set(filtered.map((row) => row.deckId)).size, [filtered]);
  const selectedDecks = useMemo(() => new Set(chosen.map((row) => row.deckId)).size, [chosen]);

  async function remove() {
    if (!snapshot?.length || request.current || !ready) return;
    const list = snapshot;
    const controller = new AbortController();
    request.current = controller;
    stopRequested.current = false;
    setStopping(false);
    setDeleting(true);
    setConfirmed(0);
    setError("");
    setNotice("");
    try {
      const task = deleteBlankFlashcards(owner, list, {
        signal: controller.signal,
        onProgress: setConfirmed,
        shouldStop: () => stopRequested.current,
      });
      trackWebWrite(task);
      const result = await task;
      if (controller.signal.aborted) return;
      const done = new Set(result.confirmed);
      setRows((old) => old.filter((row) => !done.has(row.id)));
      setSelected(new Set(result.remaining));
      setSnapshot(null);
      setNotice(
        `${fmt(result.confirmed.length)} de ${fmt(list.length)} cartões excluídos e confirmados.`,
      );
      if (result.error) {
        setError(result.error + " Faça uma nova busca para conferir os cartões restantes.");
        setReady(false);
      }
      await refreshFlashcards();
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : "Exclusão não confirmada.");
        setReady(false);
        setSnapshot(null);
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setDeleting(false);
      }
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !deleting) onClose();
      }}
    >
      <DialogContent className="flex max-h-[90dvh] w-[calc(100%-1rem)] max-w-4xl flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle>Cartões com lacunas</DialogTitle>
          <DialogDescription>
            Localize cartões de frente com marcadores como [...] e […] nos seus baralhos privados.
            Máscaras, setas e baralhos públicos ficam fora desta busca.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div role="status" className="paper-card space-y-3 p-4">
            <p className="font-medium">Buscando em todos os seus baralhos privados…</p>
            <p className="tabular-nums text-muted-foreground">
              {fmt(scanned)} cartões encontrados até agora. A busca é paginada e não faz nenhuma
              alteração.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                request.current?.abort();
                request.current = null;
                setLoading(false);
                setError("Busca cancelada; inicie uma nova busca antes de editar.");
              }}
            >
              Cancelar busca
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="font-semibold">
                {fmt(filtered.length)} cartões · {fmt(deckCount)} baralhos
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void scan()}
                disabled={deleting}
              >
                Atualizar busca
              </Button>
            </div>
            <label className="relative block">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                className="field pl-9"
                aria-label="Filtrar cartões com lacunas"
                placeholder="Buscar por baralho ou trecho da frente"
                value={search}
                disabled={deleting}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSelected(new Set());
                  setLimit(PAGE);
                }}
              />
            </label>
            <div className="paper-card flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span className="flex items-center gap-2 font-semibold">
                <CheckSquare className="size-4 text-primary-text" aria-hidden="true" />
                {fmt(chosen.length)} selecionados · {fmt(selectedDecks)} baralhos
              </span>
              <div className="flex flex-wrap gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!ready || !visible.length || deleting}
                  onClick={() =>
                    setSelected((old) =>
                      changeSelectedIds(
                        old,
                        visible.map((row) => row.id),
                        true,
                      ),
                    )
                  }
                >
                  Selecionar visíveis
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!ready || !filtered.length || deleting}
                  onClick={() => setSelected(new Set(filtered.map((row) => row.id)))}
                >
                  Selecionar todos os {fmt(filtered.length)}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!selected.size || deleting}
                  onClick={() => setSelected(new Set())}
                >
                  Limpar
                </Button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto overscroll-contain rounded-lg border border-border">
              {visible.length ? (
                <ul className="divide-y divide-border">
                  {visible.map((row) => (
                    <li key={row.id} className="flex items-start gap-3 p-3">
                      <input
                        className="mt-1 size-5 shrink-0 accent-primary"
                        type="checkbox"
                        aria-label={`Selecionar cartão ${row.id}`}
                        checked={selected.has(row.id)}
                        disabled={!ready || deleting}
                        onChange={(e) =>
                          setSelected((old) => changeSelectedIds(old, [row.id], e.target.checked))
                        }
                      />
                      <div className="min-w-0">
                        <p
                          className="break-words text-xs font-semibold text-primary-text"
                          title={row.deckName}
                        >
                          {ankiDeckLeafName(row.deckName)}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm">
                          {row.excerpt}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="p-4 text-center text-muted-foreground">
                  {ready ? "Nenhum cartão encontrado." : "A busca precisa ser concluída."}
                </p>
              )}
              {limit < filtered.length && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={deleting}
                  className="w-full"
                  onClick={() => setLimit((old) => old + PAGE)}
                >
                  Mostrar mais · {fmt(visible.length)} de {fmt(filtered.length)}
                </Button>
              )}
            </div>
            {notice && (
              <p role="status" className="text-sm">
                {notice}
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
              <Button type="button" variant="outline" disabled={deleting} onClick={onClose}>
                Fechar
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={!ready || !chosen.length || deleting}
                onClick={() => setSnapshot([...chosen])}
              >
                <Trash2 aria-hidden="true" /> Excluir {fmt(chosen.length)} selecionados
              </Button>
            </div>
          </>
        )}
        <AlertDialog
          open={!!snapshot}
          onOpenChange={(open) => {
            if (!open && !deleting) setSnapshot(null);
          }}
        >
          <AlertDialogContent overlayClassName="z-[92]" className="z-[93]">
            <AlertDialogHeader>
              <AlertDialogTitle>
                Excluir {fmt(snapshot?.length ?? 0)} cartões com lacunas?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Você selecionou cartões de {fmt(new Set(snapshot?.map((row) => row.deckId)).size)}{" "}
                baralhos privados. Somente os IDs selecionados que ainda contêm lacunas serão
                excluídos. Os cartões e seu histórico de revisão serão apagados definitivamente. Os
                baralhos permanecerão.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {deleting && (
              <p role="status" className="tabular-nums">
                {fmt(confirmed)} de {fmt(snapshot?.length ?? 0)} confirmados.
              </p>
            )}
            <AlertDialogFooter>
              {deleting && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={stopping}
                  onClick={() => {
                    stopRequested.current = true;
                    setStopping(true);
                  }}
                >
                  {stopping ? "Interrompendo…" : "Parar após o lote atual"}
                </Button>
              )}
              <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
              <Button
                type="button"
                variant="destructive"
                disabled={deleting}
                onClick={() => void remove()}
              >
                {deleting ? "Excluindo…" : "Confirmar exclusão"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
