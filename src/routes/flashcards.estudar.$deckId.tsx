import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { pictures } from "@/lib/card-media";
import { FlashcardsBackLink } from "@/components/FlashcardsBackLink";
import { parseStudyReturn } from "@/lib/study-navigation";
import { FlashcardLoadStatus } from "@/components/FlashcardLoadStatus";
import { isScheduledCardDue } from "@/lib/dashboard-today";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Maximize2,
  Minus,
  X,
  Shuffle,
  RotateCcw,
  Bookmark,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  flashcardImageKey,
  flashcardImagePosition,
  getFlashcardImage,
  readImageGroup,
  useFlashcardPhoto,
  useFlashcards,
  usePrefetchCardPhoto,
  type Flashcard,
} from "@/lib/flashcards";
import { useSession } from "@/lib/store";
import { isDue, RATINGS, reviewIntervalLabel, type Rating } from "@/lib/srs";
import { nativeFeedback } from "@/lib/native";
import { isNativeShell } from "@/lib/platform";
import { FlashcardComplement } from "@/components/FlashcardComplement";
import { splitFlashcardBack } from "@/lib/flashcard-back";
import { ankiDeckLeafName } from "@/lib/anki-deck-name";
import { ImageViewer, type GalleryRequest } from "@/components/ImageViewer";
import { ImageFlashcardStudy } from "@/components/ImageFlashcardPreview";

export const Route = createFileRoute("/flashcards/estudar/$deckId")({
  head: () => ({
    links: [
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Lora:wght@400;500;600;700&family=Roboto:wght@400;500;700&display=swap",
      },
    ],
    meta: [
      { title: "Estudar flashcards — Caderno" },
      { name: "description", content: "Sessão de revisão com repetição espaçada." },
      { property: "og:title", content: "Estudar flashcards — Caderno" },
      { property: "og:description", content: "Sessão de revisão com repetição espaçada." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: parseStudyReturn,
  component: Estudar,
});

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = a[i],
      other = a[j];
    if (current !== undefined && other !== undefined) [a[i], a[j]] = [other, current];
  }
  return a;
}

function groupImageCards(cards: Flashcard[]) {
  const grouped: Flashcard[][] = [];
  const imageGroups = new Map<string, Flashcard[]>();
  for (const card of cards) {
    const key = flashcardImageKey(card);
    const group = key ? imageGroups.get(key) : undefined;
    if (group) {
      group.push(card);
    } else {
      const next = [card];
      grouped.push(next);
      if (key) imageGroups.set(key, next);
    }
  }
  return grouped.flat();
}

function Estudar() {
  const { deckId } = Route.useParams();
  return <StudySession key={deckId} deckId={deckId} />;
}

function StudySession({ deckId }: { deckId: string }) {
  const origin = Route.useSearch();
  const overdueOnly = deckId === "vencidos";
  const reviewAll = deckId === "hoje" || overdueOnly;
  const { ready, loadError, decks, cards, deckImages, reviewCard } = useFlashcards(
    overdueOnly ? "scheduled" : reviewAll ? "due" : `deck:${deckId}`,
  );
  const { session: account } = useSession();

  const base = useMemo(() => {
    if (overdueOnly)
      return groupImageCards(cards.filter((card) => isScheduledCardDue(card.next_due)));
    if (reviewAll)
      return groupImageCards(
        cards.filter((c) => isDue(c.next_due ? Date.parse(c.next_due) : null)),
      );
    const positions = new Map(
      deckImages
        .filter((image) => image.deck_id === deckId)
        .map((image) => [image.id, image.position]),
    );
    return groupImageCards(
      cards
        .filter((c) => c.deck_id === deckId)
        .sort(
          (a, b) => flashcardImagePosition(a, positions) - flashcardImagePosition(b, positions),
        ),
    );
  }, [cards, deckImages, deckId, overdueOnly, reviewAll]);

  const [session, setSession] = useState<Flashcard[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [done, setDone] = useState(0);
  const [acertos, setAcertos] = useState(0);
  const [dificuldades, setDificuldades] = useState(0);
  const [imageRatings, setImageRatings] = useState<Record<string, Rating>>({});
  const [restartKey, setRestartKey] = useState(0);

  const [instant, setInstant] = useState(false);
  const [fontScale, setFontScale] = useState(1);
  const [frontStyle, setFrontStyle] = useState("vinho");
  const bookmarkKey = account?.user.id ? "caderno.flashcard.bookmarks." + account.user.id : null;
  const [bookmarks, setBookmarks] = useState<{ key: string | null; ids: string[] }>({
    key: null,
    ids: [],
  });
  useEffect(() => {
    let ids: string[] = [];
    if (bookmarkKey) {
      try {
        const stored: unknown = JSON.parse(localStorage.getItem(bookmarkKey) ?? "[]");
        if (Array.isArray(stored))
          ids = stored.filter((id): id is string => typeof id === "string");
      } catch {
        /* Existing review remains available without browser storage. */
      }
    }
    setBookmarks({ key: bookmarkKey, ids });
  }, [bookmarkKey]);
  const [bookmarkError, setBookmarkError] = useState(false);
  const [reviewRatings, setReviewRatings] = useState<Record<string, Rating>>({});
  const ratingLock = useRef(false);
  const suppressFlip = useRef(false);
  const [pre, setPre] = useState<Rating | null>(null);
  const touch = useRef<number | null>(null);
  const [imageRequest, setImageRequest] = useState<
    (GalleryRequest & { cardId: string; revealed: boolean }) | null
  >(null);
  const zoomButton = useRef<HTMLButtonElement>(null);
  const frontZoomButton = useRef<HTMLButtonElement>(null);
  const cardButton = useRef<HTMLButtonElement>(null);
  const tiltLayer = useRef<HTMLDivElement>(null);
  const finishedHeading = useRef<HTMLHeadingElement>(null);
  const keys = useRef<{
    rate: (r: Rating) => void;
    go: (n: number) => void;
    idx: number;
    len: number;
    flipped: boolean;
    pre: Rating | null;
    finished: boolean;
    flip: () => void;
    setPre: (r: Rating | null) => void;
    setFlipped: (v: boolean) => void;
  } | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const k = keys.current;
      const t = e.target instanceof Element ? e.target : null;
      if (
        e.repeat ||
        e.isComposing ||
        document.querySelector('[role="dialog"]') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        t?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")
      )
        return;
      if (!isNativeShell && e.key === "Escape") {
        e.preventDefault();
        document.querySelector<HTMLAnchorElement>(".fc-review-exit")?.click();
        return;
      }
      if (!k || k.finished) return;
      if (!isNativeShell && e.key.toLowerCase() === "f") {
        const zoom = k.flipped ? zoomButton.current : frontZoomButton.current;
        if (zoom) {
          e.preventDefault();
          zoom.click();
        }
        return;
      }
      const map: Record<string, Rating> = { "1": "nao_sei", "2": "dificil", "3": "sei" };
      const r = map[e.key];
      if (r) {
        e.preventDefault();
        if (k.flipped) k.rate(r);
        else {
          k.setPre(r);
          k.setFlipped(true);
        }
      } else if (e.key === " " || e.key === "Enter") {
        const control = t?.closest("a[href], button, summary, [role='button']");
        if (control && control !== cardButton.current) return;
        e.preventDefault();
        k.setPre(null);
        k.flip();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (k.idx < k.len) k.go(k.idx + 1);
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "p") {
        e.preventDefault();
        if (k.idx > 0) k.go(k.idx - 1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [drag, setDrag] = useState(0);
  const deck = decks.find((d) => d.id === deckId);
  // Freeze the queue once cards load so DB updates don't reshuffle the session.
  if (session === null && ready && !loadError && base.length) setSession(base);
  const queue = session ?? base;
  const card = queue[idx];
  const bookmarked = !!card && bookmarks.key === bookmarkKey && bookmarks.ids.includes(card.id);
  function toggleBookmark() {
    if (!card || !bookmarkKey || bookmarks.key !== bookmarkKey) return;
    const ids = bookmarked
      ? bookmarks.ids.filter((id) => id !== card.id)
      : [...bookmarks.ids, card.id];
    try {
      localStorage.setItem(bookmarkKey, JSON.stringify(ids));
      setBookmarks({ key: bookmarkKey, ids });
      setBookmarkError(false);
    } catch {
      setBookmarkError(true);
    }
  }
  const photo = useFlashcardPhoto(card, ready && !loadError, account?.user.id);
  const imageKey = card ? flashcardImageKey(card) : null;
  const imageDeck = imageKey ? decks.find((d) => d.id === card?.deck_id) : undefined;
  const imageQueue = imageKey ? queue.filter((c) => flashcardImageKey(c) === imageKey) : [];
  const nextImageIndex = idx + imageQueue.length;
  usePrefetchCardPhoto(
    queue[idx + 1],
    ready && !loadError && flipped && !imageKey && !photo.loadingPhoto && !photo.photoError,
    account?.user.id,
  );
  const imagePosition = card?.image_id
    ? deckImages.find((image) => image.id === card.image_id)?.position
    : 1;
  const legacyImage = !reviewAll && !card?.image_id ? imageDeck?.image_source : undefined;
  const imagesInDeck = imageDeck
    ? deckImages.filter((image) => image.deck_id === imageDeck.id)
    : [];
  // New images start at position 2 when the original image occupies position 1.
  const hasLegacyImage = Boolean(
    legacyImage ||
    (imageKey && !card?.image_id) ||
    (imageDeck && !reviewAll && imageDeck.image_source) ||
    (reviewAll && imagesInDeck.length && imagesInDeck.every((image) => image.position > 1)),
  );
  const imageCount = imagesInDeck.length + Number(hasLegacyImage);
  const imageQuery = useQuery({
    queryKey: ["flashcard-image", account?.user.id, card?.deck_id, card?.image_id],
    enabled: !!account && !!imageKey && !legacyImage,
    queryFn: ({ signal }) => getFlashcardImage(card!.deck_id, card!.image_id ?? null, signal),
    staleTime: Infinity,
  });
  const groupQuery = useQuery({
    queryKey: ["flashcard-image-group", account?.user.id, card?.deck_id, imageKey],
    enabled: !!account && !!imageKey && reviewAll,
    queryFn: ({ signal }) =>
      readImageGroup(account!.user.id, card!.deck_id, card!.image_id ?? null, signal),
    staleTime: 60_000,
  });
  const imageCards = reviewAll
    ? (groupQuery.data ?? [])
    : cards.filter((c) => !!imageKey && flashcardImageKey(c) === imageKey);
  const diagramSource = legacyImage ?? imageQuery.data;
  const finished = idx >= queue.length;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const scene = cardButton.current?.closest(".fc-scene");
      if (scene && scene.getBoundingClientRect().top < 0)
        scene.scrollIntoView?.({ block: "start", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [flipped, card?.id]);
  useEffect(() => {
    clearCardTilt(tiltLayer.current);
  }, [card?.id, flipped, idx, instant]);
  useEffect(() => {
    if (finished) finishedHeading.current?.focus();
  }, [finished]);

  if (!ready) return <LoadingBlock kind="editor" label="Carregando…" />;
  if (loadError)
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <FlashcardsBackLink origin={origin} className="study-back-link">
          <ArrowLeft aria-hidden="true" /> Voltar aos flashcards
        </FlashcardsBackLink>
        <FlashcardLoadStatus scope={loadError} />
      </div>
    );
  if (!queue.length) {
    return (
      <div className="py-16 text-center">
        <p className="text-muted-foreground">
          {overdueOnly
            ? "Nenhum flashcard vencido."
            : reviewAll
              ? "Nenhum cartão para revisar hoje."
              : "Este baralho não tem cartões."}
        </p>
        <FlashcardsBackLink origin={origin} className="study-back-link mt-4">
          <ArrowLeft aria-hidden="true" /> Voltar aos flashcards
        </FlashcardsBackLink>
      </div>
    );
  }

  function go(next: number) {
    let start = next;
    const destination = queue[start];
    const key = destination ? flashcardImageKey(destination) : null;
    if (key) {
      while (start > 0 && flashcardImageKey(queue[start - 1]!) === key) start--;
    }
    // Disable the flip transition while swapping cards so the next back face never shows.
    setInstant(true);
    setFlipped(false);
    setPre(null);
    setIdx(start);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setInstant(false);
        ratingLock.current = false;
        cardButton.current?.focus({ preventScroll: true });
      }),
    );
  }

  function restart() {
    setSession(base);
    go(0);
    setDone(0);
    setAcertos(0);
    setDificuldades(0);
    setImageRatings({});
    setReviewRatings({});
    setRestartKey((version) => version + 1);
  }

  function recordImageRating(card: Flashcard, rating: Rating) {
    setImageRatings((previous) => ({ ...previous, [card.id]: rating }));
    setReviewRatings((previous) => ({ ...previous, [card.id]: rating }));
    void reviewCard(card, rating);
    void nativeFeedback(rating === "sei" ? "success" : rating === "nao_sei" ? "error" : "warning");
    if (rating === "sei") setAcertos((n) => n + 1);
    else setDificuldades((n) => n + 1);
    setDone((n) => n + 1);
  }

  function rate(r: Rating) {
    if (!card || ratingLock.current) return;
    ratingLock.current = true;
    setReviewRatings((previous) => ({ ...previous, [card.id]: r }));
    void reviewCard(card, r);
    void nativeFeedback(r === "sei" ? "success" : r === "nao_sei" ? "error" : "warning");
    if (r === "sei") setAcertos((n) => n + 1);
    else setDificuldades((n) => n + 1);
    setDone((n) => n + 1);
    // "Não sei" re-adds the card once at the end; every rating advances.
    if (r === "nao_sei" && !queue.slice(idx + 1).some((c) => c.id === card.id))
      setSession([...queue, card]);
    go(idx + 1);
  }
  keys.current =
    imageKey ||
    imageRequest ||
    (photo.loadingPhoto && !(flipped ? card?.back : card?.front)?.trim())
      ? null
      : {
          rate,
          go,
          idx,
          len: queue.length,
          flipped,
          pre,
          finished,
          flip: () => setFlipped((v) => !v),
          setPre,
          setFlipped,
        };

  function moveTilt(event: PointerEvent<HTMLDivElement>) {
    const layer = tiltLayer.current;
    if (
      !layer ||
      event.pointerType !== "mouse" ||
      flipped ||
      instant ||
      !window.matchMedia(
        "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
      ).matches
    )
      return;
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    if (!width || !height) return;
    const x = ((event.clientX - left) / width) * 2 - 1;
    const y = ((event.clientY - top) / height) * 2 - 1;
    // Limit the combined angle, including at the corners.
    const scale = 3 / Math.max(1, Math.hypot(x, y));
    layer.style.setProperty("--fc-tilt-x", `${(-y * scale).toFixed(2)}deg`);
    layer.style.setProperty("--fc-tilt-y", `${(x * scale).toFixed(2)}deg`);
    // The brighter end points toward the pointer, with a weaker reflection opposite.
    const lightAngle = Math.hypot(x, y) < 0.12 ? 135 : (Math.atan2(-x, y) * 180) / Math.PI;
    layer.style.setProperty("--fc-light-angle", `${Math.round(lightAngle)}deg`);
    layer.dataset["tiltActive"] = "true";
  }

  const { answer, complement } = splitFlashcardBack(card?.back ?? "");
  const frontImages = pictures({ ...photo, image_side: card?.image_side }, "front");
  const backImages = pictures({ ...photo, image_side: card?.image_side }, "back");
  const photoInComplement = !!complement && !!photo.image && card?.image_side !== "front";
  const visible = flipped ? backImages : frontImages;
  const visibleImage = visible[0];
  function openImage(opener = zoomButton.current, index = 0) {
    if (!card || !visibleImage || !opener) return;
    setImageRequest({
      cardId: card.id,
      revealed: flipped,
      images: visible.map((src) => ({
        src,
        alt: flipped ? "Imagem do verso do flashcard" : "Imagem da frente do flashcard",
      })),
      index,
      opener,
    });
  }
  const current = cards.find((item) => item.id === card?.id) ?? card;
  const deckTitle = overdueOnly
    ? "Flashcards vencidos"
    : reviewAll
      ? "Revisão de hoje"
      : (deck ? ankiDeckLeafName(deck.name) : "Estudo");
  const totalUnique = new Set(queue.map((item) => item.id)).size;
  const uniqueRatings = Object.values(reviewRatings);
  const uniqueDone = uniqueRatings.length;
  const uniqueCorrect = uniqueRatings.filter((rating) => rating === "sei").length;
  const progress = (
    <div className="fc-review-progress" role="status">
      <span className="font-semibold tabular-nums">
        {Math.min(uniqueDone, totalUnique)} / {totalUnique} avaliados
      </span>
      <div className="progress-track" aria-hidden="true">
        <div
          className="progress-fill"
          style={{ width: `${Math.min(100, (uniqueDone / Math.max(1, totalUnique)) * 100)}%` }}
        />
      </div>
      <span>
        {uniqueCorrect} sei · {uniqueDone - uniqueCorrect} dificuldades
      </span>
    </div>
  );
  const fontControls = (
    <div className="fc-font-tools" role="group" aria-label="Tamanho do texto">
      <button
        type="button"
        aria-label="Diminuir texto"
        disabled={fontScale <= 0.85}
        onClick={() =>
          setFontScale((size) => Math.max(0.85, Math.round((size - 0.15) * 100) / 100))
        }
      >
        A−
      </button>
      <button
        type="button"
        aria-label="Aumentar texto"
        disabled={fontScale >= (isNativeShell ? 1.6 : 1.35)}
        onClick={() =>
          setFontScale((size) =>
            Math.min(isNativeShell ? 1.6 : 1.35, Math.round((size + 0.15) * 100) / 100),
          )
        }
      >
        A+
      </button>
    </div>
  );
  const sceneClick = (event: MouseEvent<HTMLElement>) => {
    if (
      suppressFlip.current ||
      (event.target as Element).closest("button, a, summary, input, [data-review-photo]") ||
      window.getSelection()?.toString()
    )
      return;
    setFlipped((value) => !value);
  };
  return (
    <div
      className={
        isNativeShell
          ? "flashcard-review mx-auto min-w-0 max-w-2xl space-y-4"
          : `flashcard-review flashcard-review-focus ${imageKey || finished ? "fc-review-alternate" : ""}`
      }
      data-front-style={frontStyle}
    >
      {isNativeShell ? (
        <>
          <header className="flex min-w-0 flex-wrap items-end justify-between gap-x-3 gap-y-1 border-b border-border pb-3">
            <div className="min-w-0">
              <FlashcardsBackLink origin={origin} className="study-back-link mb-2">
                <ArrowLeft aria-hidden="true" /> Sair da revisão
              </FlashcardsBackLink>
              <h1 className="study-title">
                {overdueOnly
                  ? "Flashcards vencidos"
                  : reviewAll
                    ? "Revisão de hoje"
                    : (deck ? ankiDeckLeafName(deck.name) : "Estudo")}
              </h1>
            </div>
            {(reviewAll || base.some((item) => !item.image_annotation)) && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="quiet-action"
                  onClick={() => {
                    setSession(groupImageCards(shuffle(queue)));
                    setIdx(0);
                    setFlipped(false);
                  }}
                >
                  Embaralhar
                </button>
                <button type="button" className="quiet-action" onClick={restart}>
                  Reiniciar
                </button>
              </div>
            )}
          </header>

          {(!imageKey || reviewAll) && (
            <div>
              <div
                className="flex flex-wrap justify-between gap-1 text-sm tabular-nums text-muted-foreground"
                role="status"
              >
                <span>
                  {Math.min(idx + 1, queue.length)} de {queue.length}
                </span>
                <span>
                  {acertos} sei · {dificuldades} dificuldades
                </span>
              </div>
              <div className="progress-track mt-1" aria-hidden="true">
                <div
                  className="progress-fill"
                  style={{ width: `${(done / queue.length) * 100}%` }}
                />
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <header className="fc-review-header">
            <div className="fc-review-heading">
              <FlashcardsBackLink origin={origin} className="fc-review-exit">
                <X aria-hidden="true" className="size-5" />
                <span className="sr-only">Sair da revisão</span>
              </FlashcardsBackLink>
              <div className="min-w-0">
                <p className="fc-review-eyebrow">Revisão de flashcards</p>
                <h1 className="fc-review-title" title={!reviewAll ? deck?.name : undefined}>{deckTitle}</h1>
                {!imageKey && !finished && (
                  <p className="fc-review-position">
                    Cartão {idx + 1} de {queue.length}
                  </p>
                )}
              </div>
            </div>
            <div className="fc-review-toolbar flex flex-wrap gap-2">
              {!imageKey && !finished && (
                <select
                  aria-label="Estilo da frente"
                  className="fc-front-style"
                  value={frontStyle}
                  onChange={(event) => setFrontStyle(event.target.value)}
                >
                  <option value="vinho">Vinho</option>
                  <option value="creme">Creme</option>
                  <option value="vermelho">Vermelho contido</option>
                </select>
              )}
              {!imageKey && !finished && bookmarkKey && (
                <button
                  type="button"
                  aria-label={
                    bookmarked
                      ? "Remover marcador deste dispositivo"
                      : "Salvar marcador neste dispositivo"
                  }
                  title="Marcador salvo neste dispositivo"
                  aria-pressed={bookmarked}
                  className="study-back-link fc-bookmark"
                  onClick={toggleBookmark}
                >
                  <Bookmark className="size-4" aria-hidden="true" />
                </button>
              )}
              {(reviewAll || base.some((item) => !item.image_annotation)) && (
                <button
                  type="button"
                  className="study-back-link"
                  onClick={() => {
                    setSession(groupImageCards(shuffle(queue)));
                    go(0);
                  }}
                >
                  <Shuffle className="size-4" aria-hidden="true" /> Embaralhar
                </button>
              )}
              <button type="button" className="study-back-link" onClick={restart}>
                <RotateCcw className="size-4" aria-hidden="true" /> Reiniciar
              </button>
            </div>
          </header>

          {bookmarkError && (
            <p role="status" className="fc-bookmark-error">
              Não foi possível salvar o marcador neste dispositivo.
            </p>
          )}
          {finished && progress}
        </>
      )}

      {imageKey ? (
        <>
          {imageCount > 1 && (
            <p className="text-sm font-medium text-muted-foreground">
              Imagem {imagePosition} de {imageCount}
            </p>
          )}
          {diagramSource && (!reviewAll || groupQuery.data) ? (
            <ImageFlashcardStudy
              key={`${imageKey}-${restartKey}`}
              source={diagramSource}
              cards={imageCards}
              eligibleIds={imageQueue.map((c) => c.id)}
              sessionRatings={imageRatings}
              onRate={recordImageRating}
              focusMode={!isNativeShell}
            />
          ) : !imageQuery.isError &&
            !groupQuery.isError &&
            ((!legacyImage && imageQuery.isPending) || (reviewAll && groupQuery.isPending)) ? (
            isNativeShell ? (
              <LoadingBlock kind="image" label="Carregando imagem…" />
            ) : (
              <div className="fc-image-loading-card" role="status">
                <span className="sr-only">Carregando imagem.</span>
                <Skeleton className="fc-image-skeleton" aria-hidden="true" />
              </div>
            )
          ) : (
            <div className="space-y-2">
              <p role="status">Não foi possível carregar a imagem.</p>
              {(imageQuery.isError || groupQuery.isError) && (
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    if (imageQuery.isError) void imageQuery.refetch();
                    if (groupQuery.isError) void groupQuery.refetch();
                  }}
                >
                  Tentar novamente
                </button>
              )}
            </div>
          )}
          {!isNativeShell ? (
            <footer className="fc-review-footer fc-image-review-footer">
              <div className="fc-review-progress" role="status">
                <span className="font-semibold tabular-nums">
                  {imageQueue.filter((item) => imageRatings[item.id]).length} / {imageQueue.length}{" "}
                  avaliadas
                </span>
                <div className="progress-track" aria-hidden="true">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${(100 * imageQueue.filter((item) => imageRatings[item.id]).length) / Math.max(1, imageQueue.length)}%`,
                    }}
                  />
                </div>
                {imageQueue.length < queue.length && (
                  <span>
                    {uniqueDone} de {totalUnique} na sessão
                  </span>
                )}
              </div>
              <div className="fc-review-navigation" role="group" aria-label="Navegação da revisão">
                <button
                  type="button"
                  className="study-back-link disabled:opacity-50"
                  disabled={idx === 0}
                  onClick={() => go(idx - 1)}
                >
                  ← Anterior
                </button>
                <button type="button" className="btn-primary" onClick={() => go(nextImageIndex)}>
                  {queue[nextImageIndex]?.image_annotation
                    ? "Próxima imagem →"
                    : nextImageIndex >= queue.length
                      ? "Concluir sessão"
                      : "Continuar →"}
                </button>
              </div>
              <span className="fc-review-shortcuts font-semibold">
                Caderno<span style={{ color: "var(--fc-review-red)" }}>.</span>
              </span>
            </footer>
          ) : (
            (reviewAll || imageQueue.length < queue.length) && (
              <div
                className="flex flex-wrap justify-center gap-2"
                role="group"
                aria-label="Navegação da revisão"
              >
                <button
                  type="button"
                  className="quiet-action disabled:opacity-50"
                  disabled={idx === 0}
                  onClick={() => go(idx - 1)}
                >
                  {idx > 0 && queue[idx - 1]?.image_annotation ? "← Imagem anterior" : "← Anterior"}
                </button>
                <button type="button" className="quiet-action" onClick={() => go(nextImageIndex)}>
                  {queue[nextImageIndex]?.image_annotation
                    ? "Próxima imagem →"
                    : nextImageIndex >= queue.length
                      ? "Concluir sessão"
                      : "Continuar →"}
                </button>
              </div>
            )
          )}
        </>
      ) : finished ? (
        <div className="paper-card space-y-3 p-8 text-center">
          <h2 ref={finishedHeading} tabIndex={-1} className="study-section-title">
            Sessão concluída
          </h2>
          <p className="text-sm text-muted-foreground">
            {isNativeShell ? acertos : uniqueCorrect} dominados ·{" "}
            {isNativeShell ? dificuldades : uniqueDone - uniqueCorrect} com dificuldade nesta
            sessão.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className="chip" onClick={restart}>
              Estudar novamente
            </button>
            <FlashcardsBackLink origin={origin} className="btn-primary">
              Voltar
            </FlashcardsBackLink>
          </div>
        </div>
      ) : (
        card &&
        (isNativeShell ? (
          <>
            <div
              className="fc-scene"
              data-dragging={drag !== 0}
              onPointerMove={moveTilt}
              onPointerLeave={() => clearCardTilt(tiltLayer.current)}
              onPointerCancel={() => clearCardTilt(tiltLayer.current)}
              onPointerDown={(event) => {
                const layer = tiltLayer.current;
                clearCardTilt(layer);
                if (layer && event.pointerType === "touch" && !flipped && !instant)
                  layer.dataset["pressed"] = "true";
              }}
              onPointerUp={() => clearCardTilt(tiltLayer.current)}
              onTouchStart={(e) => {
                touch.current = (e.target as HTMLElement).closest("[data-review-photo]")
                  ? null
                  : (e.touches[0]?.clientX ?? null);
              }}
              onTouchMove={(e) => {
                if (touch.current !== null && flipped)
                  setDrag((e.touches[0]?.clientX ?? 0) - touch.current);
              }}
              onTouchCancel={() => {
                touch.current = null;
                setDrag(0);
              }}
              onTouchEnd={() => {
                const d = drag;
                touch.current = null;
                setDrag(0);
                if (flipped && Math.abs(d) > 90) setPre(d > 0 ? "sei" : "nao_sei");
              }}
            >
              <div
                className={drag ? "" : "fc-drag"}
                style={{
                  transform: drag ? `translateX(${drag}px) rotate(${drag / 20}deg)` : undefined,
                }}
              >
                <div ref={tiltLayer} className="fc-tilt" data-front={!flipped && !instant}>
                  <button
                    ref={cardButton}
                    type="button"
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest("[data-review-photo]"))
                        openImage(
                          zoomButton.current,
                          Number((event.target as HTMLElement).dataset["index"] ?? 0),
                        );
                      else setFlipped((v) => !v);
                    }}
                    className="fc-card3d rounded-xl focus-visible:outline-offset-[-3px]"
                    data-flipped={flipped}
                    data-instant={instant}
                  >
                    <div className="fc-face" aria-hidden={flipped}>
                      <span className="sr-only">Virar cartão. </span>
                      <p className="text-xs font-semibold text-muted-foreground">
                        Frente do cartão
                      </p>
                      <p className="reading max-w-prose whitespace-pre-wrap">{card.front}</p>
                      {!flipped &&
                        frontImages.map((img, index) => (
                          <img
                            key={index}
                            data-index={index}
                            src={img}
                            alt="Imagem da frente"
                            data-review-photo
                            className="max-h-56 max-w-full cursor-zoom-in rounded object-contain"
                          />
                        ))}
                      <p className="text-xs text-muted-foreground">
                        {card.area} · {card.subject}
                      </p>
                    </div>
                    <div
                      className="fc-face fc-back"
                      aria-hidden={!flipped}
                      style={{
                        borderColor:
                          drag > 40 ? "var(--success)" : drag < -40 ? "var(--primary)" : undefined,
                      }}
                    >
                      <span className="sr-only">Mostrar frente do cartão. </span>
                      <p className="text-xs font-semibold text-primary-text">Resposta</p>
                      <p className="reading max-w-prose whitespace-pre-wrap">{answer}</p>
                      {flipped &&
                        !photoInComplement &&
                        backImages.map((img, index) => (
                          <img
                            key={index}
                            data-index={index}
                            src={img}
                            alt="Imagem do verso"
                            data-review-photo
                            className="max-h-56 max-w-full cursor-zoom-in rounded object-contain"
                          />
                        ))}
                      <p className="text-xs text-muted-foreground">
                        {card.area} · {card.subject}
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {flipped && !!complement && (
              <FlashcardComplement key={card.id} text={complement}>
                {photoInComplement && flipped && visibleImage && (
                  <button
                    ref={zoomButton}
                    type="button"
                    className="block max-w-full cursor-zoom-in rounded focus-visible:outline-2 focus-visible:outline-ring"
                    aria-haspopup="dialog"
                    aria-label="Ver imagem em tela cheia"
                    onClick={(event) => openImage(event.currentTarget)}
                  >
                    <img
                      src={visibleImage}
                      alt=""
                      className="max-h-56 max-w-full rounded object-contain"
                    />
                  </button>
                )}
              </FlashcardComplement>
            )}

            <div
              className="flex flex-wrap justify-center gap-2"
              role="group"
              aria-label="Navegação da revisão"
            >
              <button
                type="button"
                className="quiet-action disabled:opacity-50"
                disabled={idx === 0}
                onClick={() => go(idx - 1)}
              >
                ← Anterior
              </button>
              <button
                type="button"
                className={flipped ? "quiet-action" : "btn-primary min-h-11"}
                onClick={() => setFlipped((value) => !value)}
              >
                {flipped ? "Mostrar frente" : "Revelar resposta"}
              </button>
              <button type="button" className="quiet-action" onClick={() => go(idx + 1)}>
                Pular →
              </button>
            </div>

            {photo.loadingPhoto && (
              <p role="status" className="text-center text-sm text-muted-foreground">
                Verificando imagem do cartão…
              </p>
            )}
            {photo.photoError && (
              <button type="button" className="quiet-action" onClick={() => void photo.refetch()}>
                Tentar carregar a imagem novamente
              </button>
            )}
            {visibleImage && (!flipped || !photoInComplement) && (
              <div className="flex justify-center">
                <button
                  ref={zoomButton}
                  type="button"
                  className="quiet-action min-h-11"
                  aria-haspopup="dialog"
                  onClick={(event) => openImage(event.currentTarget)}
                >
                  <Maximize2 className="size-4" aria-hidden="true" /> Ver imagem em tela cheia
                </button>
              </div>
            )}
            <ImageViewer
              request={
                imageRequest && card.id === imageRequest.cardId && flipped === imageRequest.revealed
                  ? imageRequest
                  : null
              }
              title="Imagem do flashcard"
              onClose={() => setImageRequest(null)}
            />

            {flipped && (
              <div
                className="fc-rate grid grid-cols-3 gap-2"
                role="group"
                aria-label="Avaliar resposta"
              >
                {RATINGS.map((r, i) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`${r.id === "sei" ? "chip border-success bg-success-soft text-success" : r.id === "dificil" ? "chip border-warning bg-warning-soft text-warning" : "chip border-destructive bg-destructive-soft text-destructive"} ${pre === r.id ? "ring-3 ring-ring" : ""}`}
                    aria-keyshortcuts={String(i + 1)}
                    onClick={() => rate(r.id)}
                  >
                    <span className="mr-1 hidden text-xs opacity-60 sm:inline" aria-hidden="true">
                      {i + 1}
                    </span>
                    {r.label}
                  </button>
                ))}
              </div>
            )}
            {flipped && (
              <p className="text-center text-xs text-muted-foreground sm:hidden">
                Deslize para destacar uma opção. Toque na avaliação para confirmar.
              </p>
            )}
            <p className="hidden text-center text-xs text-muted-foreground sm:block">
              Atalhos: Espaço/Enter virar · 1 Não sei · 2 Dificuldade · 3 Sei · → pular · ← ou P
              voltar
            </p>
          </>
        ) : (
          <>
            <div className="fc-review-stage">
              <div
                className="fc-scene"
                data-dragging={drag !== 0}
                onPointerMove={moveTilt}
                onPointerLeave={() => clearCardTilt(tiltLayer.current)}
                onPointerCancel={() => clearCardTilt(tiltLayer.current)}
                onPointerDown={(event) => {
                  const layer = tiltLayer.current;
                  clearCardTilt(layer);
                  if (
                    layer &&
                    event.pointerType === "touch" &&
                    !flipped &&
                    !instant &&
                    !(event.target as Element).closest("button, [data-review-photo]")
                  )
                    layer.dataset["pressed"] = "true";
                }}
                onPointerUp={() => clearCardTilt(tiltLayer.current)}
                onTouchStart={(event) => {
                  touch.current = (event.target as Element).closest(
                    "button, summary, a, [data-review-photo]",
                  )
                    ? null
                    : (event.touches[0]?.clientX ?? null);
                }}
                onTouchMove={(event) => {
                  if (touch.current !== null && flipped)
                    setDrag((event.touches[0]?.clientX ?? 0) - touch.current);
                }}
                onTouchCancel={() => {
                  touch.current = null;
                  setDrag(0);
                }}
                onTouchEnd={() => {
                  const distance = drag;
                  touch.current = null;
                  setDrag(0);
                  if (flipped && Math.abs(distance) > 90) {
                    suppressFlip.current = true;
                    setPre(distance > 0 ? "sei" : "nao_sei");
                    window.setTimeout(() => {
                      suppressFlip.current = false;
                    }, 350);
                  }
                }}
              >
                <div
                  className={drag ? "" : "fc-drag"}
                  style={{
                    transform: drag ? `translateX(${drag}px) rotate(${drag / 20}deg)` : undefined,
                  }}
                >
                  <div ref={tiltLayer} className="fc-tilt" data-front={!flipped && !instant}>
                    <div
                      className="fc-card3d fc-review-card"
                      data-flipped={flipped}
                      data-instant={instant}
                    >
                      <div
                        className="fc-face fc-front"
                        aria-hidden={flipped}
                        inert={flipped}
                        onClick={sceneClick}
                      >
                        <div className="fc-review-inner">
                          <div className="fc-face-toolbar">
                            <span className="fc-card-badge">
                              <BookOpen className="size-5" aria-hidden="true" />
                            </span>
                            <span className="fc-face-label">Frente do cartão</span>
                            {fontControls}
                          </div>
                          <div
                            className="fc-front-content"
                            data-image-only={!card.front.trim() && !!frontImages.length}
                          >
                            {card.front.trim() && (
                              <>
                                <p className="fc-face-label fc-question-label">Pergunta</p>
                                <p
                                  className="fc-question-text"
                                  style={{
                                    fontSize: `calc(clamp(1.375rem, 2.1vw, 1.75rem) * ${fontScale})`,
                                  }}
                                >
                                  {card.front}
                                </p>
                              </>
                            )}
                            {!flipped &&
                              frontImages.map((img, index) => (
                                <button
                                  key={index}
                                  data-index={index}
                                  ref={frontZoomButton}
                                  type="button"
                                  data-review-photo
                                  className="fc-review-photo"
                                  aria-label="Ver imagem em tela cheia"
                                  aria-haspopup="dialog"
                                  onClick={(event) => openImage(event.currentTarget, index)}
                                >
                                  <img src={img} alt="Imagem da frente do flashcard" />
                                  <span>
                                    <Maximize2 className="size-4" aria-hidden="true" /> Ampliar
                                  </span>
                                </button>
                              ))}
                          </div>
                          <div className="fc-face-footer">
                            <span>{[card.area, card.subject].filter(Boolean).join(" › ")}</span>
                            <button
                              ref={cardButton}
                              type="button"
                              onClick={() => setFlipped(true)}
                              className="fc-face-flip"
                              aria-label="Virar cartão"
                            >
                              Clique para virar ↻
                            </button>
                          </div>
                        </div>
                      </div>
                      <div
                        className="fc-face fc-back"
                        aria-hidden={!flipped}
                        inert={!flipped}
                        onClick={sceneClick}
                        style={{
                          borderColor:
                            drag > 40
                              ? "var(--success)"
                              : drag < -40
                                ? "var(--primary)"
                                : undefined,
                        }}
                      >
                        <div className="fc-review-inner">
                          <div className="fc-face-toolbar">
                            <span className="fc-card-badge">
                              <BookOpen className="size-5" aria-hidden="true" />
                            </span>
                            <span className="fc-face-label">Resposta</span>
                            {fontControls}
                          </div>
                          {card.front.trim() && <p className="fc-question-recap">{card.front}</p>}
                          <div
                            className="fc-back-content"
                            data-image-only={!answer.trim() && !complement && !!backImages.length}
                          >
                            {answer.trim() && (
                              <p
                                className="fc-answer-text"
                                style={{
                                  fontSize: `calc(clamp(1.1875rem, 1.75vw, 1.5rem) * ${fontScale})`,
                                }}
                              >
                                {answer}
                              </p>
                            )}
                            {flipped &&
                              !photoInComplement &&
                              backImages.map((img, index) => (
                                <button
                                  key={index}
                                  data-index={index}
                                  ref={zoomButton}
                                  type="button"
                                  data-review-photo
                                  className="fc-review-photo"
                                  aria-label="Ver imagem em tela cheia"
                                  aria-haspopup="dialog"
                                  onClick={(event) => openImage(event.currentTarget, index)}
                                >
                                  <img src={img} alt="Imagem do verso do flashcard" />
                                  <span>
                                    <Maximize2 className="size-4" aria-hidden="true" /> Ampliar
                                  </span>
                                </button>
                              ))}
                            {!!complement && (
                              <div className="fc-review-complement" key={card.id}>
                                <h2>Complemento</h2>
                                <p style={{ fontSize: `calc(.925rem * ${fontScale})` }}>
                                  {complement}
                                </p>
                                {photoInComplement && flipped && visibleImage && (
                                  <button
                                    ref={zoomButton}
                                    type="button"
                                    data-review-photo
                                    className="fc-review-photo"
                                    aria-label="Ver imagem em tela cheia"
                                    aria-haspopup="dialog"
                                    onClick={(event) => openImage(event.currentTarget)}
                                  >
                                    <img src={visibleImage} alt="Imagem do complemento" />
                                    <span>
                                      <Maximize2 className="size-4" aria-hidden="true" /> Ampliar
                                    </span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          <div
                            className="fc-rate fc-review-ratings"
                            role="group"
                            aria-label="Avaliar resposta"
                          >
                            {RATINGS.map((r, i) => {
                              const Icon = r.id === "sei" ? Check : r.id === "dificil" ? Minus : X;
                              const grade =
                                r.id === "sei" ? "good" : r.id === "dificil" ? "hard" : "bad";
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  data-rating={grade}
                                  data-selected={pre === r.id}
                                  className={`fc-review-rating ${pre === r.id ? "ring-3 ring-ring" : ""}`}
                                  aria-keyshortcuts={String(i + 1)}
                                  onClick={() => rate(r.id)}
                                >
                                  <span className="fc-rating-icon">
                                    <Icon className="size-5" aria-hidden="true" />
                                  </span>
                                  <span className="fc-rating-text">
                                    <strong>{r.label}</strong>
                                    {current && (
                                      <small>
                                        {reviewIntervalLabel(
                                          {
                                            intervalDays: current.interval_days,
                                            ease: current.ease,
                                            reps: current.reps,
                                            mastery: current.mastery,
                                          },
                                          r.id,
                                        )}
                                      </small>
                                    )}
                                  </span>
                                  <kbd aria-hidden="true">{i + 1}</kbd>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {photo.loadingPhoto && (
                <p role="status" className="text-center text-sm text-muted-foreground">
                  Verificando imagem do cartão…
                </p>
              )}
              {photo.photoError && (
                <button
                  type="button"
                  className="quiet-action mx-auto"
                  onClick={() => void photo.refetch()}
                >
                  Tentar carregar a imagem novamente
                </button>
              )}
            </div>
            <ImageViewer
              request={
                imageRequest && card.id === imageRequest.cardId && flipped === imageRequest.revealed
                  ? imageRequest
                  : null
              }
              title="Imagem do flashcard"
              onClose={() => setImageRequest(null)}
            />
            <footer className="fc-review-footer">
              {progress}
              <div className="fc-review-navigation" role="group" aria-label="Navegação da revisão">
                <button
                  type="button"
                  className="study-back-link disabled:opacity-50"
                  disabled={idx === 0}
                  onClick={() => go(idx - 1)}
                >
                  ← Anterior
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => setFlipped((value) => !value)}
                >
                  {flipped ? "Mostrar frente" : "Revelar resposta"}
                </button>
                <button type="button" className="study-back-link" onClick={() => go(idx + 1)}>
                  Pular →
                </button>
              </div>
              <p className="fc-review-shortcuts">
                Espaço/Enter: virar · 1, 2, 3: avaliar · ←/→: navegar · F: imagem · Esc: sair
              </p>
            </footer>
            {flipped && (
              <p className="fc-touch-hint">
                Deslize para destacar uma opção. Toque na avaliação para confirmar.
              </p>
            )}
          </>
        ))
      )}
    </div>
  );
}

function clearCardTilt(layer: HTMLDivElement | null) {
  if (!layer) return;
  delete layer.dataset["pressed"];
  if (!layer.dataset["tiltActive"]) return;
  delete layer.dataset["tiltActive"];
  layer.style.removeProperty("--fc-tilt-x");
  layer.style.removeProperty("--fc-tilt-y");
  layer.style.removeProperty("--fc-light-angle");
}
