import { LoadingBlock } from "@/components/ui/skeleton";
import { ShareToGroupButton } from "@/components/ShareToGroupButton";
import { StudyDeckEditor } from "@/components/StudyDeckEditor";
import { FlashcardsBackLink } from "@/components/FlashcardsBackLink";
import { parseStudyReturn } from "@/lib/study-navigation";
import { useSession } from "@/lib/store";
import { FlashcardLoadStatus } from "@/components/FlashcardLoadStatus";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { lazy, Suspense, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import {
  flashcardImageKey,
  flashcardImagePosition,
  useFlashcardDeckOptions,
  useFlashcardPhoto,
  useFlashcards,
  withDeckPhotos,
  type Flashcard,
} from "@/lib/flashcards";
import { MASTERY_LABEL, isDue } from "@/lib/srs";
import { downloadOfflineDeck } from "@/lib/flashcards-offline";
import { ImageViewer, type GalleryRequest } from "@/components/ImageViewer";
import { FlashcardEditor } from "@/components/FlashcardEditor";
import { FlashcardArrowColor } from "@/components/FlashcardArrowColor";
import { DeckActions } from "@/components/DeckActions";
import { DeckImporter } from "@/components/DeckImporter";
import { FlashcardBulkPanel } from "@/components/FlashcardBulkPanel";
import {
  BULK_DIFFICULTIES,
  changeSelectedIds,
  filterFlashcardRows,
  hasFlashcardBlank,
} from "@/lib/flashcard-bulk";
import { ankiDeckLeafName } from "@/lib/anki-deck-name";
import { deckHierarchyPath } from "@/lib/flashcard-deck-hierarchy";
import { supabase } from "@/integrations/supabase/client";
import { buildDeckJson, downloadDeckPayload, type CardDraft } from "@/lib/flashcard-json";

const ImageFlashcardPreview = lazy(() =>
  import("@/components/ImageFlashcardPreview").then((module) => ({
    default: module.ImageFlashcardPreview,
  })),
);

export const Route = createFileRoute("/flashcards/$deckId")({
  head: () => ({
    meta: [
      { title: "Baralho — Caderno" },
      { name: "description", content: "Gerencie e estude os cartões do baralho." },
      { property: "og:title", content: "Baralho — Caderno" },
      { property: "og:description", content: "Gerencie e estude os cartões do baralho." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: parseStudyReturn,
  component: DeckPage,
});

const CARD_BATCH_SIZE = 25;

function DeckPage() {
  const { deckId } = Route.useParams();
  return <DeckDetails key={deckId} deckId={deckId} />;
}

function DeckDetails({ deckId }: { deckId: string }) {
  const origin = Route.useSearch();
  const { session } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    ready,
    loadError,
    decks,
    cards,
    deckImages,
    updateDeck,
    deleteDeck,
    duplicateDeck,
    createDeck,
    appendDeckImage,
    importDeckImages,
    addCards,
    updateCard,
    deleteCard,
    duplicateCard,
  } = useFlashcards(`deck:${deckId}`);
  const offlinePending = useRef(false);
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [savingOffline, setSavingOffline] = useState(false);
  const [editingDeck, setEditingDeck] = useState(false);
  const [editingCard, setEditingCard] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addingImage, setAddingImage] = useState(false);
  const [savingImage, setSavingImage] = useState(false);
  const imageSavePending = useRef(false);
  const imageRequest = useRef<{ id: string; deckId: string; source: string; cards: string } | null>(
    null,
  );
  const [showImport, setShowImport] = useState(false);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(CARD_BATCH_SIZE);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedCards, setSelectedCards] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkNotice, setBulkNotice] = useState("");
  const [bulkArea, setBulkArea] = useState("");
  const [bulkSubject, setBulkSubject] = useState("");
  const [bulkDifficulty, setBulkDifficulty] = useState("");
  const [blankOnly, setBlankOnly] = useState(false);
  const resetSelection = () => {
    setSelectedCards(new Set());
    setLimit(CARD_BATCH_SIZE);
    setBulkNotice("");
  };
  const deckOptions = useFlashcardDeckOptions(session?.user.id, showImport);
  const importDecks = useMemo(() => {
    const byId = new Map(deckOptions.data?.map((deck) => [deck.id, deck]));
    for (const deck of decks) byId.set(deck.id, deck);
    return [...byId.values()];
  }, [deckOptions.data, decks]);

  const deck = decks.find((d) => d.id === deckId);
  const imagePositions = useMemo(
    () =>
      new Map(
        deckImages
          .filter((image) => image.deck_id === deckId)
          .map((image) => [image.id, image.position]),
      ),
    [deckImages, deckId],
  );
  const deckCards = useMemo(
    () =>
      cards
        .filter((c) => c.deck_id === deckId)
        .sort(
          (a, b) =>
            flashcardImagePosition(a, imagePositions) - flashcardImagePosition(b, imagePositions) ||
            (a.image_position ?? 0) - (b.image_position ?? 0),
        ),
    [cards, deckId, imagePositions],
  );
  const editingItem = deckCards.find((c) => c.id === editingCard);
  const editPhoto = useFlashcardPhoto(editingItem, !!editingItem, session?.user.id);
  const imageCount = imagePositions.size + Number(!!deck?.image_source);
  const filtered = useMemo(() => {
    const rows = filterFlashcardRows(deckCards, {
      search,
      area: bulkArea,
      subject: bulkSubject,
      difficulty: bulkDifficulty,
    });
    return blankOnly ? rows.filter((card) => hasFlashcardBlank(card.front)) : rows;
  }, [deckCards, search, bulkArea, bulkSubject, bulkDifficulty, blankOnly]);
  const chosenCards = useMemo(
    () => filtered.filter((card) => selectedCards.has(card.id)),
    [filtered, selectedCards],
  );
  const filterAreas = useMemo(
    () =>
      [...new Set(deckCards.map((c) => c.area))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "pt-BR")),
    [deckCards],
  );
  const filterSubjects = useMemo(
    () =>
      [...new Set(deckCards.filter((c) => !bulkArea || c.area === bulkArea).map((c) => c.subject))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "pt-BR")),
    [deckCards, bulkArea],
  );
  const privateBulk = !!session?.user.id && deck?.is_public !== true;
  const imageGroupSizes = useMemo(() => {
    const sizes = new Map<string, number>();
    for (const card of deckCards) {
      const key = flashcardImageKey(card);
      if (key) sizes.set(key, (sizes.get(key) ?? 0) + 1);
    }
    return sizes;
  }, [deckCards]);
  const dominados = deckCards.filter((c) => c.mastery === "dominado").length;
  const dueN = deckCards.filter((c) => isDue(c.next_due ? Date.parse(c.next_due) : null)).length;

  if (!ready) return <LoadingBlock kind="decks" label="Carregando…" />;
  if (loadError)
    return (
      <div className="mx-auto max-w-2xl app-catalog-surface space-y-4">
        <FlashcardsBackLink origin={origin} className="study-back-link">
          <ArrowLeft aria-hidden="true" /> Voltar aos flashcards
        </FlashcardsBackLink>
        <FlashcardLoadStatus scope={loadError} />
      </div>
    );
  if (!deck)
    return (
      <div className="space-y-3 py-16 text-center text-muted-foreground">
        <p>Baralho não encontrado.</p>
        <FlashcardsBackLink origin={origin} className="study-back-link">
          <ArrowLeft aria-hidden="true" /> Voltar aos flashcards
        </FlashcardsBackLink>
      </div>
    );

  async function downloadDeck() {
    if (!deck || offlinePending.current) return;
    offlinePending.current = true;
    setSavingOffline(true);
    setOfflineError(null);
    try {
      await downloadOfflineDeck(deck, await withDeckPhotos(deckId, deckCards));
      toast.success("Baralho baixado para estudar offline.");
    } catch (error) {
      setOfflineError(
        error instanceof Error ? error.message : "Não foi possível baixar o baralho.",
      );
    } finally {
      offlinePending.current = false;
      setSavingOffline(false);
    }
  }

  async function removeDeck() {
    if (!confirm(`Excluir o baralho "${deck!.name}" e seus ${deckCards.length} cartões?`)) return;
    try {
      await deleteDeck(deck!.id);
      toast.success("Baralho excluído");
      navigate({ to: "/flashcards" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir");
    }
  }

  async function saveImage(source: string, drafts: CardDraft[]) {
    if (imageSavePending.current) return;
    const cards = JSON.stringify(drafts);
    if (
      !imageRequest.current ||
      imageRequest.current.deckId !== deckId ||
      imageRequest.current.source !== source ||
      imageRequest.current.cards !== cards
    ) {
      imageRequest.current = { id: crypto.randomUUID(), deckId, source, cards };
    }
    imageSavePending.current = true;
    setSavingImage(true);
    try {
      await appendDeckImage(deckId, source, drafts, imageRequest.current.id);
      imageRequest.current = null;
      setAddingImage(false);
      toast.success("Imagem adicionada ao baralho");
    } finally {
      imageSavePending.current = false;
      setSavingImage(false);
    }
  }

  async function inlinePhotos(cards: CardDraft[]) {
    for (const c of cards)
      if (c.image && !c.image.startsWith("data:")) {
        c.image = await (await import("@/lib/flashcards-offline")).media(c.image);
      }
    return cards;
  }
  async function exportDeck() {
    try {
      const { data, error } = await supabase.rpc("export_flashcard_deck", {
        target_deck_id: deckId,
      });
      if (error?.code === "PGRST202" && deck && !deckCards.some((card) => card.image_id)) {
        const fullCards = await withDeckPhotos(deckId, deckCards);
        downloadDeckPayload(
          buildDeckJson(
            deck.name,
            fullCards.map((card) => ({
              ...card,
              annotation: card.image_annotation ?? undefined,
            })),
            deck.image_source,
          ),
        );
      } else {
        if (error) throw error;
        const payload = data as unknown as { cards: CardDraft[] };
        await inlinePhotos(payload.cards);
        downloadDeckPayload(payload);
      }
    } catch {
      toast.error("Não foi possível exportar o baralho.");
    }
  }

  return (
    <div className="deck-detail min-w-0 space-y-5">
      <header className="space-y-3 border-b border-border pb-4">
        <div>
          <FlashcardsBackLink origin={origin} className="study-back-link mb-2">
            <ArrowLeft aria-hidden="true" /> Flashcards
          </FlashcardsBackLink>
          {deckHierarchyPath(deck).length > 1 && (
            <p
              className="mb-2 text-xs text-muted-foreground break-words"
              title={deckHierarchyPath(deck).join(" › ")}
            >
              Pasta: {deckHierarchyPath(deck).slice(0, -1).join(" › ")}
            </p>
          )}
          <h1 className="study-title" title={deck.name}>
            {ankiDeckLeafName(deck.name)}
          </h1>
          {deck.description && (
            <p className="mt-1 text-sm text-muted-foreground">{deck.description}</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            {deck.area} · {deck.subject} · criado em{" "}
            {new Date(deck.created_at).toLocaleDateString("pt-BR")}
          </p>
        </div>
        <ShareToGroupButton kind="deck" id={deck.id} title={deck.name} />
        <DeckActions
          study={
            <Link
              to="/flashcards/estudar/$deckId"
              params={{ deckId }}
              search={origin}
              className="btn-primary min-h-11 whitespace-nowrap"
            >
              Estudar{dueN ? ` (${dueN})` : ""}
            </Link>
          }
          downloading={savingOffline}
          downloadFailed={!!offlineError}
          canDownload={deckCards.length > 0}
          onDownload={() => void downloadDeck()}
          editing={editingDeck}
          onEdit={() => setEditingDeck((v) => !v)}
          onDuplicate={() =>
            void duplicateDeck(deck.id).then(
              () => toast.success("Baralho duplicado"),
              (e) => toast.error(e.message),
            )
          }
          isPublic={!!deck.is_public}
          onTogglePublic={() =>
            void updateDeck(deck.id, { is_public: !deck.is_public }).then(
              () => {
                void queryClient.invalidateQueries({ queryKey: ["community-decks"] });
                toast.success(
                  deck.is_public ? "Baralho agora é privado" : "Baralho publicado na Comunidade",
                );
              },
              (e) => toast.error(e.message),
            )
          }
          onExport={() => void exportDeck()}
          onDelete={removeDeck}
        />
        <button
          className="chip"
          onClick={async () => {
            try {
              const { downloadZip } = await import("@/lib/flashcard-zip");
              const cards = await withDeckPhotos(deckId, deckCards);
              await inlinePhotos(cards);
              await downloadZip(deck.name, cards);
            } catch (error) {
              toast.error((error as Error).message);
            }
          }}
        >
          Exportar ZIP
        </button>
      </header>
      {offlineError && (
        <div role="alert" className="paper-card space-y-2 p-4 text-sm">
          <p>
            Não foi possível concluir o download. A cópia anterior e as avaliações pendentes foram
            mantidas.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {offlineError.split("\n").map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="border-b border-border pb-4">
        <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
          <span className="text-muted-foreground">Progresso de aprendizagem</span>
          <span>
            {dominados}/{deckCards.length} dominados
          </span>
        </div>
        <div className="progress-track mt-2">
          <div
            className="progress-fill"
            style={{ width: deckCards.length ? `${(dominados / deckCards.length) * 100}%` : 0 }}
          />
        </div>
      </div>

      {editingDeck && (
        <StudyDeckEditor
          deck={deck}
          onCancel={() => setEditingDeck(false)}
          onSave={async (values) => {
            await updateDeck(deck.id, values);
            await queryClient.invalidateQueries({ queryKey: ["study-decks", session?.user.id] });
            setEditingDeck(false);
            toast.success("Baralho atualizado");
          }}
        />
      )}

      <h2 className="study-section-title">Cartões</h2>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="chip min-h-11"
          aria-expanded={adding}
          disabled={selectMode}
          onClick={() => setAdding((v) => !v)}
        >
          Adicionar cartão
        </button>
        <button
          type="button"
          className="chip min-h-11"
          aria-expanded={addingImage}
          disabled={savingImage || selectMode}
          onClick={() => {
            imageRequest.current = null;
            setAddingImage((visible) => !visible);
          }}
        >
          Adicionar imagem
        </button>
        <button
          type="button"
          className="chip min-h-11"
          aria-expanded={showImport}
          disabled={selectMode}
          onClick={() => setShowImport((v) => !v)}
        >
          Importar JSON, ZIP ou Anki
        </button>
        <input
          className="field flex-1 basis-52 text-sm"
          aria-label="Pesquisar cartões"
          placeholder="Pesquisar cartões…"
          value={search}
          disabled={bulkBusy}
          onChange={(e) => {
            setSearch(e.target.value);
            resetSelection();
          }}
        />
      </div>

      {privateBulk && (
        <div className="space-y-2">
          <div className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid min-w-0 gap-1 text-sm">
              Área dos cartões
              <select
                className="field"
                value={bulkArea}
                disabled={bulkBusy}
                onChange={(e) => {
                  setBulkArea(e.target.value);
                  setBulkSubject("");
                  resetSelection();
                }}
              >
                <option value="">Todas</option>
                {filterAreas.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-sm">
              Assunto dos cartões
              <select
                className="field"
                value={bulkSubject}
                disabled={bulkBusy}
                onChange={(e) => {
                  setBulkSubject(e.target.value);
                  resetSelection();
                }}
              >
                <option value="">Todos</option>
                {filterSubjects.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-sm">
              Dificuldade dos cartões
              <select
                className="field"
                value={bulkDifficulty}
                disabled={bulkBusy}
                onChange={(e) => {
                  setBulkDifficulty(e.target.value);
                  resetSelection();
                }}
              >
                <option value="">Todas</option>
                {BULK_DIFFICULTIES.map((a) => (
                  <option key={a}>{a}</option>
                ))}
                <option value="__none">Sem dificuldade</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                className="size-5 accent-primary"
                type="checkbox"
                checked={blankOnly}
                disabled={bulkBusy}
                onChange={(e) => {
                  setBlankOnly(e.target.checked);
                  resetSelection();
                }}
              />{" "}
              Somente cartões com lacunas
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="text-muted-foreground">
              {filtered.length.toLocaleString("pt-BR")} cartões no filtro
            </p>
            <button
              type="button"
              className="chip min-h-11"
              aria-pressed={selectMode}
              disabled={bulkBusy || !!editingCard || adding || addingImage || showImport}
              onClick={() => {
                setSelectMode((v) => !v);
                resetSelection();
              }}
            >
              {selectMode ? "Cancelar seleção" : "Selecionar cartões"}
            </button>
          </div>
          {selectMode && (
            <div className="paper-card flex flex-wrap items-center gap-2 p-3 text-sm">
              <button
                type="button"
                className="chip min-h-11"
                disabled={bulkBusy || !filtered.length}
                onClick={() =>
                  setSelectedCards((old) =>
                    changeSelectedIds(
                      old,
                      filtered.slice(0, limit).map((c) => c.id),
                      true,
                    ),
                  )
                }
              >
                Selecionar visíveis
              </button>
              <button
                type="button"
                className="chip min-h-11"
                disabled={bulkBusy || !filtered.length}
                onClick={() => setSelectedCards(new Set(filtered.map((c) => c.id)))}
              >
                Selecionar todos os {filtered.length.toLocaleString("pt-BR")}
              </button>
              <button
                type="button"
                className="chip min-h-11"
                disabled={bulkBusy || !selectedCards.size}
                onClick={() => setSelectedCards(new Set())}
              >
                Limpar seleção
              </button>
            </div>
          )}
          {selectMode && chosenCards.length > 0 && (
            <FlashcardBulkPanel
              owner={session!.user.id}
              deckId={deckId}
              deckName={deck.name}
              selected={chosenCards}
              deckCards={deckCards}
              onBusy={setBulkBusy}
              onDone={(result) => {
                setBulkNotice(
                  result.confirmed.length.toLocaleString("pt-BR") +
                    " cartões confirmados." +
                    (result.error ? " " + result.error : ""),
                );
                setSelectedCards(new Set(result.remaining));
              }}
            />
          )}
          {bulkNotice && (
            <p role="status" className="text-sm">
              {bulkNotice}
            </p>
          )}
        </div>
      )}
      {addingImage && (
        <Suspense fallback={<LoadingBlock kind="editor" label="Carregando editor…" />}>
          <ImageFlashcardPreview
            key={deckId}
            addingToDeck
            onSave={saveImage}
            saving={savingImage}
          />
        </Suspense>
      )}
      {showImport && deckOptions.isPending && (
        <LoadingBlock kind="list" label="Carregando baralhos para importação…" />
      )}
      {showImport && deckOptions.isError && (
        <button type="button" className="chip" onClick={() => void deckOptions.refetch()}>
          Tentar carregar os baralhos novamente
        </button>
      )}
      {showImport && deckOptions.data && (
        <DeckImporter
          decks={importDecks}
          defaultDeckId={deckId}
          onCreate={async (name, link, hierarchyPath) =>
            (await createDeck({ name, ...link, ...(hierarchyPath ? { hierarchyPath } : {}) })).id
          }
          onImport={async (id, parsed) => {
            if (parsed.images.length) {
              const importedId = await importDeckImages(id, parsed);
              await navigate({ to: "/flashcards/$deckId", params: { deckId: importedId } });
              setShowImport(false);
            } else {
              const targetId = id;
              await addCards(targetId, parsed.cards, "json");
            }
          }}
        />
      )}
      {adding && (
        <div className="paper-card p-4 sm:p-6">
          <FlashcardEditor
            initial={{
              front: "",
              back: "",
              area: deck.area,
              subject: deck.subject,
              tags: [],
              difficulty: null,
            }}
            onSave={async (c) => {
              await addCards(deckId, [c]);
              toast.success("Cartão adicionado");
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        </div>
      )}

      <ul className="divide-y divide-border border-y border-border">
        {filtered.slice(0, limit).map((c, index) => (
          <li key={c.id} className="min-w-0 py-3">
            {privateBulk && selectMode && (
              <label className="mb-2 flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  aria-label={`Selecionar cartão ${index + 1}`}
                  disabled={bulkBusy}
                  checked={selectedCards.has(c.id)}
                  onChange={(e) =>
                    setSelectedCards((old) => changeSelectedIds(old, [c.id], e.target.checked))
                  }
                />{" "}
                Selecionar
              </label>
            )}
            <p className="text-sm text-muted-foreground">
              Cartão {index + 1}
              {c.media_version
                ? " · Frente: " + c.front_count + " · Verso: " + c.back_count
                : c.image || c.image_id || c.image_annotation
                  ? c.image_side === "front"
                    ? " · imagem na frente"
                    : " · imagem no verso"
                  : ""}
            </p>
            {imageCount > 1 &&
              c.image_annotation &&
              (index === 0 || flashcardImageKey(filtered[index - 1]!) !== flashcardImageKey(c)) && (
                <p className="mb-2 text-sm font-medium text-muted-foreground">
                  Imagem {flashcardImagePosition(c, imagePositions)}
                </p>
              )}
            {editingCard === c.id ? (
              c.image_annotation ? (
                <form
                  key={c.id}
                  className="space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    const back = String(form.get("answer") ?? "").trim();
                    const color = String(form.get("arrowColor") ?? "") || undefined;
                    if (!back || !c.image_annotation) return;
                    void updateCard(c.id, {
                      back,
                      image_annotation: { ...c.image_annotation, color },
                    }).then(
                      () => {
                        toast.success("Cartão salvo");
                        setEditingCard(null);
                      },
                      (error) => toast.error(error.message),
                    );
                  }}
                >
                  <label className="block space-y-1">
                    Resposta da {c.image_annotation.maskOnly ? "máscara" : "seta"}
                    <input className="field" name="answer" required defaultValue={c.back} />
                  </label>
                  {!c.image_annotation.maskOnly && (
                    <FlashcardArrowColor
                      initialColor={c.image_annotation.color}
                      name="arrowColor"
                    />
                  )}
                  <button type="submit" className="chip">
                    Salvar
                  </button>{" "}
                  <button type="button" className="chip" onClick={() => setEditingCard(null)}>
                    Cancelar
                  </button>
                </form>
              ) : editPhoto.photoError ? (
                <div role="alert">
                  Não foi possível conferir a imagem do cartão.{" "}
                  <button type="button" className="chip" onClick={() => void editPhoto.refetch()}>
                    Tentar novamente
                  </button>{" "}
                  <button type="button" className="chip" onClick={() => setEditingCard(null)}>
                    Cancelar
                  </button>
                </div>
              ) : editPhoto.image === undefined ? (
                <LoadingBlock kind="editor" label="Preparando edição…" />
              ) : (
                <FlashcardEditor
                  initial={{
                    front: c.front,
                    back: c.back,
                    area: c.area,
                    subject: c.subject,
                    tags: c.tags,
                    difficulty: c.difficulty,
                    image: editPhoto.image,
                    front_images: editPhoto.front_images,
                    back_images: editPhoto.back_images,
                    image_side: c.image_side,
                  }}
                  onSave={async (nc) => {
                    await updateCard(c.id, nc);
                    queryClient.removeQueries({
                      queryKey: ["flashcard-photo", session?.user.id, c.id],
                    });
                    toast.success("Cartão salvo");
                    setEditingCard(null);
                  }}
                  onCancel={() => setEditingCard(null)}
                />
              )
            ) : (
              <CardRow
                card={c}
                selecting={selectMode}
                owner={session?.user.id}
                onEdit={() => setEditingCard(c.id)}
                onDuplicate={
                  c.image_annotation
                    ? undefined
                    : () =>
                        duplicateCard(c.id).then(
                          () => toast.success("Cartão duplicado"),
                          (error) => toast.error(error.message),
                        )
                }
                onDelete={
                  c.image_annotation && imageGroupSizes.get(flashcardImageKey(c)!) === 1
                    ? undefined
                    : () => {
                        if (confirm("Excluir este cartão?"))
                          deleteCard(c.id).then(() => toast.success("Cartão excluído"));
                      }
                }
              />
            )}
          </li>
        ))}
      </ul>
      {filtered.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Nenhum cartão {search ? "encontrado" : "neste baralho ainda"}.
        </p>
      )}
      {filtered.length > limit && (
        <button
          type="button"
          disabled={bulkBusy}
          className="chip min-h-11"
          onClick={() => setLimit((current) => current + CARD_BATCH_SIZE)}
        >
          Mostrar mais cartões
        </button>
      )}
    </div>
  );
}

function CardRow({
  card,
  owner,
  onEdit,
  onDuplicate,
  onDelete,
  selecting,
}: {
  selecting?: boolean;
  card: Flashcard;
  owner?: string | undefined;
  onEdit: () => void;
  onDuplicate?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const photo = useFlashcardPhoto(card, open, owner);
  const all = [...photo.front_images, ...photo.back_images, ...(photo.image ? [photo.image] : [])];
  const [imageRequest, setImageRequest] = useState<GalleryRequest | null>(null);
  return (
    <div>
      <button
        type="button"
        className="block min-h-11 w-full rounded-sm text-start"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <p className="font-medium">{card.front}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {card.area} · {card.subject}
          {card.difficulty ? ` · ${card.difficulty}` : ""} · {MASTERY_LABEL[card.mastery]}
          {card.next_due && card.mastery !== "novo"
            ? ` · próxima revisão ${new Date(card.next_due).toLocaleDateString("pt-BR")}`
            : ""}
        </p>
        {card.tags.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-1">
            {card.tags.map((t) => (
              <span key={t} className="user-tag">
                {t}
              </span>
            ))}
          </p>
        )}
      </button>
      {open && (
        <div className="mt-3 border-t border-border pt-3">
          <p className="text-sm text-muted-foreground">{card.back}</p>
          {photo.loadingPhoto && <p role="status">Verificando imagem do cartão…</p>}
          {photo.photoError && (
            <button type="button" className="chip" onClick={() => void photo.refetch()}>
              Tentar carregar a imagem novamente
            </button>
          )}
          {all.map((image, index) => (
            <button
              key={index}
              type="button"
              className="mt-2 block max-w-full cursor-zoom-in rounded focus-visible:outline-ring"
              aria-haspopup="dialog"
              aria-label="Ver imagem em tela cheia"
              onClick={(event) => {
                if (image)
                  setImageRequest({
                    images: all.map((src) => ({ src, alt: "Imagem do flashcard" })),
                    index,
                    opener: event.currentTarget,
                  });
              }}
            >
              <img
                src={image}
                alt=""
                loading="lazy"
                className="max-h-48 max-w-full rounded object-contain"
              />
            </button>
          ))}
          <ImageViewer
            request={imageRequest}
            title="Imagem do flashcard"
            onClose={() => setImageRequest(null)}
          />
          {!selecting && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="chip" onClick={onEdit}>
                Editar
              </button>
              {onDuplicate && (
                <button type="button" className="chip" onClick={onDuplicate}>
                  Duplicar
                </button>
              )}
              {onDelete && (
                <button type="button" className="chip" onClick={onDelete}>
                  Excluir
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
