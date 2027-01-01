import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckSquare, SlidersHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useStudyMaterialCatalog } from "@/lib/use-study-material-catalog";
import { materialLinkCatalog, AREA_ONLY_SUBJECT } from "@/lib/study-material-link";
import { ankiDeckLeafName } from "@/lib/anki-deck-name";
import { refreshFlashcards, type Flashcard } from "@/lib/flashcards";
import { trackWebWrite } from "@/lib/web-release";
import {
  BULK_DIFFICULTIES,
  executeBulkFlashcards,
  isOrdinaryBulkCard,
  parseBulkTags,
  readBulkTargets,
  type BulkFlashcardEdit,
  type BulkFlashcardOperation,
  type BulkTagChange,
  type BulkFlashcardResult,
} from "@/lib/flashcard-bulk";

const sorted = (values: Iterable<string>) =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b, "pt-BR"));
const format = (n: number) => n.toLocaleString("pt-BR");
type Props = {
  owner: string;
  deckId: string;
  deckName: string;
  selected: Flashcard[];
  deckCards: Flashcard[];
  onDone: (result: BulkFlashcardResult) => void;
  onBusy: (busy: boolean) => void;
};
export function FlashcardBulkPanel(props: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!props.selected.length) return null;
  return (
    <section
      aria-label="Ações dos cartões selecionados"
      className="paper-card overflow-hidden text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
        <p className="flex items-center gap-2 font-semibold" role="status">
          <CheckSquare className="size-5 text-primary-text" aria-hidden="true" />
          {format(props.selected.length)}{" "}
          {props.selected.length === 1 ? "cartão selecionado" : "cartões selecionados"}
        </p>
        <Button
          type="button"
          variant="outline"
          aria-expanded={open}
          disabled={busy}
          onClick={() => setOpen((v) => !v)}
        >
          <SlidersHorizontal aria-hidden="true" /> Editar em lote
        </Button>
      </div>
      {open && (
        <BulkEditForm
          {...props}
          onBusy={(next) => {
            setBusy(next);
            props.onBusy(next);
          }}
        />
      )}
    </section>
  );
}
function BulkEditForm({ owner, deckId, deckName, selected, deckCards, onDone, onBusy }: Props) {
  const catalog = useStudyMaterialCatalog();
  const topics = useMemo(() => {
    const choices = materialLinkCatalog(catalog.facets);
    for (const c of deckCards) {
      if (!c.area.trim() || !c.subject.trim()) continue;
      if (!choices.has(c.area)) choices.set(c.area, new Set());
      if (c.subject !== AREA_ONLY_SUBJECT) choices.get(c.area)!.add(c.subject);
    }
    return choices;
  }, [catalog.facets, deckCards]);
  const [area, setArea] = useState("");
  const [subject, setSubject] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [tagMode, setTagMode] = useState<"keep" | BulkTagChange["mode"]>("keep");
  const [tags, setTags] = useState("");
  const [destination, setDestination] = useState("");
  const [confirming, setConfirming] = useState<{
    operation: BulkFlashcardOperation;
    ids: string[];
    summary: string[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [owner, deckId]);
  const ordinary = selected.every(isOrdinaryBulkCard);
  const destinations = useQuery({
    queryKey: ["bulk-private-decks", owner, deckId],
    queryFn: ({ signal }) => readBulkTargets(owner, deckId, signal),
    enabled: ordinary,
    staleTime: 30_000,
  });
  const changed = Boolean(area || difficulty || tagMode !== "keep" || destination);

  function plan() {
    setError("");
    try {
      const edit: BulkFlashcardEdit = {};
      const summary: string[] = [];
      if (area) {
        if (
          !subject ||
          !topics.has(area) ||
          (subject !== AREA_ONLY_SUBJECT && !topics.get(area)?.has(subject))
        )
          throw Error("Escolha um assunto existente ou Somente a área.");
        edit.classification = { area, subject };
        summary.push("Classificação: " + area + " · " + subject);
      }
      if (difficulty) {
        edit.difficulty =
          difficulty === "__none"
            ? null
            : (difficulty as NonNullable<BulkFlashcardEdit["difficulty"]>);
        summary.push("Dificuldade: " + (edit.difficulty ?? "Sem dificuldade"));
      }
      if (tagMode !== "keep") {
        const values = parseBulkTags(tags);
        if (!values.length && tagMode !== "replace") throw Error("Informe as etiquetas.");
        edit.tags = { mode: tagMode, values };
        const label =
          tagMode === "add" ? "Adicionar" : tagMode === "remove" ? "Remover" : "Substituir";
        summary.push(
          values.length ? label + " etiquetas: " + values.join(", ") : "Limpar todas as etiquetas",
        );
      }
      if (destination) {
        if (!ordinary || !destinations.data?.some((deck) => deck.id === destination))
          throw Error("Escolha um baralho privado de destino válido.");
        edit.deckId = destination;
        summary.push(
          "Mover para: " +
            ankiDeckLeafName(destinations.data!.find((deck) => deck.id === destination)!.name),
        );
      }
      if (!summary.length) throw Error("Escolha pelo menos uma alteração.");
      setConfirming({
        operation: { kind: "edit", edit },
        ids: selected.map((card) => card.id),
        summary,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Alterações inválidas.");
    }
  }
  async function apply() {
    if (!confirming || request.current) return;
    const snapshot = confirming;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    onBusy(true);
    setProgress(0);
    try {
      const task = executeBulkFlashcards(
        owner,
        deckId,
        snapshot.ids,
        snapshot.operation,
        undefined,
        { signal: controller.signal, onProgress: setProgress },
      );
      trackWebWrite(task);
      const result = await task;
      if (controller.signal.aborted) return;
      setConfirming(null);
      if (result.error)
        setError(
          `${format(result.confirmed.length)} de ${format(snapshot.ids.length)} confirmados. ${result.error}`,
        );
      else
        toast.success(
          snapshot.operation.kind === "delete" ? "Cartões excluídos." : "Cartões atualizados.",
        );
      onDone(result);
      await refreshFlashcards();
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : "Operação não confirmada.");
    } finally {
      request.current = null;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <div className="space-y-4 border-t border-border bg-background/30 p-3 sm:p-4">
      <div>
        <h3 className="font-semibold">Alterar dados dos cartões</h3>
        <p className="mt-1 text-muted-foreground">
          Campos em “Manter atual” não serão modificados. Frente, verso, imagens e revisões serão
          mantidos.
        </p>
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          plan();
        }}
      >
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="grid min-w-0 gap-1 font-medium">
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
          <label className="grid min-w-0 gap-1 font-medium">
            Novo assunto
            <select
              className="field"
              value={subject}
              disabled={!area || busy}
              onChange={(e) => setSubject(e.target.value)}
            >
              <option value="">{area ? "Selecione um assunto" : "Manter atual"}</option>
              <option value={AREA_ONLY_SUBJECT}>Somente a área</option>
              {sorted(topics.get(area) ?? []).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 font-medium">
            Dificuldade
            <select
              className="field"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
            >
              <option value="">Manter atual</option>
              {BULK_DIFFICULTIES.map((d) => (
                <option key={d}>{d}</option>
              ))}
              <option value="__none">Sem dificuldade</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-1 font-medium">
            Etiquetas
            <select
              className="field"
              value={tagMode}
              onChange={(e) => setTagMode(e.target.value as typeof tagMode)}
            >
              <option value="keep">Manter atuais</option>
              <option value="add">Adicionar</option>
              <option value="remove">Remover</option>
              <option value="replace">Substituir / limpar</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-1 font-medium">
            Etiquetas separadas por vírgula
            <input
              className="field"
              value={tags}
              disabled={tagMode === "keep" || busy}
              onChange={(e) => setTags(e.target.value)}
              placeholder={tagMode === "replace" ? "Vazio = limpar todas" : "Ex.: revisão, prova"}
            />
          </label>
          <label className="grid min-w-0 gap-1 font-medium">
            Mover para baralho
            <select
              className="field"
              value={destination}
              disabled={!ordinary || destinations.isPending || busy}
              onChange={(e) => setDestination(e.target.value)}
            >
              <option value="">Manter no baralho atual</option>
              {destinations.data?.map((d) => (
                <option key={d.id} value={d.id} title={d.name}>
                  {ankiDeckLeafName(d.name)}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        {catalog.partial && (
          <p className="text-xs text-muted-foreground">
            Alguns assuntos não foram carregados.{" "}
            <button type="button" className="underline" onClick={catalog.retry}>
              Tentar novamente
            </button>
            .
          </p>
        )}
        {destinations.isError && ordinary && (
          <p className="text-xs text-muted-foreground">
            Destinos indisponíveis.{" "}
            <button type="button" className="underline" onClick={() => void destinations.refetch()}>
              Tentar novamente
            </button>
            .
          </p>
        )}
        {!ordinary && (
          <p className="text-xs text-muted-foreground">
            Cartões de máscaras e setas podem ter os dados editados, mas não movidos nem removidos
            em lote porque dependem de imagens compartilhadas.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-3">
          <Button
            type="button"
            variant="ghost"
            className="text-destructive"
            disabled={busy || !ordinary}
            onClick={() => {
              setError("");
              setConfirming({
                operation: { kind: "delete" },
                ids: selected.map((c) => c.id),
                summary: [],
              });
            }}
          >
            <Trash2 aria-hidden="true" /> Excluir selecionados
          </Button>
          <Button type="submit" disabled={busy || !changed}>
            Revisar alterações
          </Button>
        </div>
      </form>
      <AlertDialog
        open={!!confirming}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirming(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirming?.operation.kind === "delete" ? "Excluir" : "Alterar"}{" "}
              {format(confirming?.ids.length ?? 0)} cartões?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Baralho: {ankiDeckLeafName(deckName)}.{" "}
              {confirming?.operation.kind === "delete"
                ? "A exclusão apaga os cartões e suas revisões definitivamente."
                : "Somente os campos listados serão alterados. O histórico e o conteúdo dos cartões serão preservados."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {!!confirming?.summary.length && (
            <ul className="space-y-1 text-sm">
              {confirming.summary.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
          {busy && (
            <p role="status">
              {format(progress)} de {format(confirming?.ids.length ?? 0)} confirmados.
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <Button
              type="button"
              variant={confirming?.operation.kind === "delete" ? "destructive" : "default"}
              disabled={busy}
              onClick={() => void apply()}
            >
              {busy ? "Processando…" : "Confirmar"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
