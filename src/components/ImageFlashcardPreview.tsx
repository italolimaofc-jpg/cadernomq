import { Skeleton } from "@/components/ui/skeleton";
import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen, Check, Maximize2, Minus, X, Eye, EyeOff, RotateCcw } from "lucide-react";
import { registerNativeBack } from "@/lib/native-back";
import { useCallback, useEffect, useId, useRef, useState, type PointerEvent } from "react";
import {
  flashcardArrowColor,
  imageArrowStart,
  imageMarkName,
  imageMaskOnly,
  MAX_FLASHCARD_IMAGE_BYTES,
  type ImageArrow as Arrow,
  type ImageAnnotation,
} from "@/lib/flashcard-image";
import { FlashcardArrowColor } from "@/components/FlashcardArrowColor";
import { MASTERY_LABEL, reviewIntervalLabel, type Rating as SrsRating } from "@/lib/srs";
import type { Flashcard } from "@/lib/flashcards";
import type { CardDraft } from "@/lib/flashcard-json";

type Point = ImageAnnotation["tip"];
type Mask = NonNullable<ImageAnnotation["mask"]>;
type Draft = { tool: "arrow" | "mask" | "mask-only"; pointerId: number; start: Point; end: Point };
type Rating = "Não sei" | "Dificuldade" | "Sei";

const labelStyle =
  "chip inline-flex min-h-11 min-w-11 w-max max-h-[80%] max-w-[45%] overflow-auto items-center justify-center !rounded-lg !whitespace-normal px-2.5 text-center text-xs font-semibold [overflow-wrap:anywhere] sm:text-sm";
const control = "chip min-h-11 disabled:opacity-50";
const primary = "btn-primary min-h-11 disabled:opacity-50";
const ratingStyle: Record<Rating, string> = {
  "Não sei": "border-destructive bg-destructive-soft text-destructive",
  Dificuldade: "border-warning bg-warning-soft text-warning",
  Sei: "border-success bg-success-soft text-success",
};
const srsRating: Record<Rating, SrsRating> = {
  "Não sei": "nao_sei",
  Dificuldade: "dificil",
  Sei: "sei",
};

const sampleSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 480">
<rect width="720" height="480" fill="#19191e"/>
<path d="M361 285c17 34 25 53 17 78l-28 70h49l20-83-7-77z" fill="#ae877d" stroke="#553c3b" stroke-width="6"/>
<path d="M518 272c74-7 105 45 78 91-22 35-81 57-133 32-40-19-30-90 55-123Z" fill="#b8887e" stroke="#553c3b" stroke-width="6"/>
<path d="M137 242C90 188 131 121 176 111c16-40 82-64 120-48 46-29 92-21 130-4 41-13 95 9 111 41 57 2 100 47 96 89 26 58-34 106-80 109-18 19-56 23-87 20-28 47-94 59-119 18-42 8-63-3-96-33-62 12-101-17-114-61Z" fill="#d7a99c" stroke="#63474a" stroke-width="7"/>
<path d="M193 150c18 2 38 14 43 32m15-77c17 4 30 12 33 26m58-37c25-10 56-7 71 3m58 4c15 9 27 27 27 39m47-5c19 6 31 24 31 41m-408 23c21-7 43-4 63 10m-37 47c17-7 25-5 41 0m303-51c18-15 39-17 56-16m-62 70c16-8 16-17 30-21m-291-138c14 4 27 17 32 28m108-44c14 8 21 21 20 32" fill="none" stroke="#85615f" stroke-width="6" stroke-linecap="round"/>
<path d="M248 241c14-49 67-89 130-89 64 0 117 45 110 90-5 39-58 72-92 47-23-18-42-24-63-9-37 22-100 1-85-39Z" fill="#9e7076"/>
<path d="M260 228c33-51 74-64 120-61 35 2 72 19 87 49" fill="none" stroke="#efc8b3" stroke-width="17" stroke-linecap="round"/>
<ellipse cx="385" cy="244" rx="38" ry="26" fill="#c8898f" stroke="#805760" stroke-width="4"/>
<path d="M520 312l-20 55m0 0 26 15m-26-15 32-7m-32 7-25-9m39-27 34-2m-40 14-33 3" fill="none" stroke="#efc8b3" stroke-width="5" stroke-linecap="round"/>
</svg>`;
const example = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(sampleSvg);
const sample: [Arrow, ...Arrow[]] = [
  { id: "thal", tip: { x: 0.53, y: 0.51 }, label: { x: 0.93, y: 0.48 }, answer: "Tálamo" },
  {
    id: "cortex",
    tip: { x: 0.29, y: 0.26 },
    label: { x: 0.05, y: 0.13 },
    answer: "Córtex cerebral",
  },
  { id: "cereb", tip: { x: 0.74, y: 0.73 }, label: { x: 0.94, y: 0.83 }, answer: "Cerebelo" },
  {
    id: "stem",
    tip: { x: 0.52, y: 0.79 },
    label: { x: 0.1, y: 0.89 },
    answer: "Tronco encefálico",
  },
];

const percent = (n: number) => `${n * 100}%`;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const rectangle = (a: Point, b: Point): Mask => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});
const hasSpan = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) >= 0.018;
const line = (a: Point, b: Point) => ({
  x1: percent(a.x),
  y1: percent(a.y),
  x2: percent(b.x),
  y2: percent(b.y),
});
const position = (m: Mask) => ({
  left: percent(m.x),
  top: percent(m.y),
  width: percent(m.width),
  height: percent(m.height),
});
const isSafeLocalFile = (file: File) =>
  /^(image\/(png|jpeg|webp))$/.test(file.type) && file.size <= MAX_FLASHCARD_IMAGE_BYTES;

function FlashcardImage({
  source,
  arrows,
  revealed,
  activeId,
  plain,
  editing,
  handlers,
  draft,
  onReveal,
  fullscreen,
  focusMode,
}: {
  source: string;
  arrows: Arrow[];
  revealed: string[];
  activeId?: string | undefined;
  plain: boolean;
  editing: boolean;
  handlers?:
    | {
        onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
        onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
        onPointerUp: (event: PointerEvent<HTMLDivElement>) => void;
        onPointerCancel: () => void;
      }
    | undefined;
  draft?: Draft | null | undefined;
  fullscreen?: boolean;
  focusMode?: boolean;
  onReveal: (id: string) => void;
}) {
  const marker = useId().replace(/[^a-zA-Z0-9_-]/g, "_");
  const [dimensions, setDimensions] = useState<{ source: string; ratio: number }>();
  const [failedSource, setFailedSource] = useState<string>();
  const [retry, setRetry] = useState(0);
  const failed = focusMode && failedSource === source;
  const ratio = dimensions?.source === source ? dimensions.ratio : undefined;
  const visible = !failed && !plain && (!focusMode || !!ratio || fullscreen);
  const colors = new Set(["#cf8fa0", "#d4d0d0", "#f28b97", "#acaab4"]);
  for (const { color } of arrows) if (color && flashcardArrowColor.test(color)) colors.add(color);
  return (
    <div
      className={
        fullscreen
          ? "w-fit max-w-full shrink-0 overflow-hidden rounded-xl"
          : focusMode
            ? "fc-image-surface"
            : "paper-card overflow-hidden"
      }
      data-loading={focusMode && !fullscreen && !ratio && !failed}
      data-error={failed}
      style={
        focusMode && ratio && !fullscreen
          ? { width: `min(100%, calc(min(47dvh, 30rem) * ${ratio}))` }
          : undefined
      }
    >
      <div
        {...handlers}
        data-annotation-surface
        className={`relative select-none ${handlers ? "touch-none cursor-crosshair" : ""}`}
      >
        <img
          key={retry}
          src={source}
          onError={focusMode ? () => setFailedSource(source) : undefined}
          hidden={failed || undefined}
          alt={source === example ? "Ilustração de exemplo do encéfalo" : "Imagem do flashcard"}
          onLoad={
            focusMode
              ? (event) => {
                  setFailedSource(undefined);
                  const { naturalWidth, naturalHeight } = event.currentTarget;
                  if (naturalWidth && naturalHeight)
                    setDimensions({ source, ratio: naturalWidth / naturalHeight });
                }
              : undefined
          }
          draggable={false}
          className={
            fullscreen
              ? "block h-auto max-h-[calc(100dvh-8rem)] w-auto max-w-full select-none"
              : "block h-auto w-full select-none"
          }
        />
        {focusMode && !fullscreen && !ratio && !failed && (
          <div className="pointer-events-none absolute inset-0" role="status" aria-busy="true">
            <span className="sr-only">Carregando imagem.</span>
            <Skeleton className="size-full rounded-lg" />
          </div>
        )}
        {failed && (
          <div className="fc-image-error" role="status">
            <p>Não foi possível carregar a imagem.</p>
            <button
              type="button"
              className="quiet-action"
              onClick={() => {
                setFailedSource(undefined);
                setRetry((value) => value + 1);
              }}
            >
              Tentar novamente
            </button>
          </div>
        )}
        {visible && (
          <>
            <svg
              className="pointer-events-none absolute inset-0 size-full overflow-visible"
              aria-hidden="true"
            >
              <defs>
                {[...colors].map((fill) => (
                  <marker
                    key={fill}
                    id={`${marker}-${fill.slice(1)}`}
                    markerWidth="7"
                    markerHeight="7"
                    refX="6"
                    refY="3.5"
                    orient="auto"
                    markerUnits="userSpaceOnUse"
                  >
                    <path d="M0 0 7 3.5 0 7Z" fill={fill} />
                  </marker>
                ))}
              </defs>
              {arrows
                .filter((a) => !a.maskOnly)
                .map((a) => {
                  const active = a.id === activeId;
                  const color =
                    a.color && colors.has(a.color)
                      ? a.color
                      : focusMode
                        ? active
                          ? "#f28b97"
                          : "#acaab4"
                        : active
                          ? "#cf8fa0"
                          : "#d4d0d0";
                  return (
                    <line
                      key={a.id}
                      {...line(imageArrowStart(a), a.tip)}
                      stroke={color}
                      strokeWidth={active ? "2.5" : "1.7"}
                      markerEnd={`url(#${marker}-${color.slice(1)})`}
                    />
                  );
                })}
              {draft?.tool === "arrow" && hasSpan(draft.start, draft.end) && (
                <line
                  {...line(draft.end, draft.start)}
                  stroke="#cf8fa0"
                  strokeDasharray="5 4"
                  strokeWidth="2.5"
                  markerEnd={`url(#${marker}-cf8fa0)`}
                />
              )}
            </svg>
            {draft && draft.tool !== "arrow" && (
              <div
                className="pointer-events-none absolute border border-dashed border-[#d39aa9] bg-[#542c40]/70"
                style={position(rectangle(draft.start, draft.end))}
              />
            )}
            {arrows.map((a, index) => {
              const open = revealed.includes(a.id);
              const lit = activeId === a.id;
              const name = imageMarkName(a, index);
              const shown = editing ? a.answer || name : open ? a.answer : "?";
              const mask = a.mask;
              const style = mask
                ? position(mask)
                : {
                    left: percent(a.label.x),
                    top: percent(a.label.y),
                    transform: `translate(-${percent(a.label.x)}, -${percent(a.label.y)})`,
                  };
              const classes = `absolute z-10 ${labelStyle} ${mask ? "!min-h-0 !min-w-0 !max-w-none !max-h-none !px-0.5 !py-0 !leading-tight [scrollbar-width:none]" : ""} ${lit ? "chip-active" : mask && !open ? "!border-[#9a6671] !bg-[#211c25] text-white" : "border-border bg-card text-foreground"}`;
              return editing ? (
                <span key={a.id} className={`pointer-events-none ${classes}`} style={style}>
                  {shown}
                </span>
              ) : (
                <button
                  key={a.id}
                  type="button"
                  className={focusMode ? classes + " fc-review-mark" : classes}
                  data-active={focusMode ? lit : undefined}
                  data-open={focusMode ? open : undefined}
                  style={style}
                  aria-pressed={open}
                  aria-label={open ? `${name}: ${a.answer}` : `Revelar ${name.toLowerCase()}`}
                  onClick={() => onReveal(a.id)}
                >
                  {shown}
                </button>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

export function ImageFlashcardPreview({
  onSave,
  saving,
  addingToDeck = false,
}: {
  onSave: (source: string, cards: CardDraft[]) => Promise<void>;
  saving: boolean;
  addingToDeck?: boolean;
}) {
  const [source, setSource] = useState(addingToDeck ? "" : example);
  const [arrows, setArrows] = useState<Arrow[]>(addingToDeck ? [] : sample);
  const [selected, setSelected] = useState(addingToDeck ? "" : sample[0].id);
  const [mode, setMode] = useState<"edit" | "study" | "explore">("edit");
  const [tool, setTool] = useState<Draft["tool"]>("arrow");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const inProgress = useRef<Draft | null>(null);
  const uploadGeneration = useRef(0);
  const nextId = useRef(0);

  useEffect(
    () => () => {
      uploadGeneration.current += 1;
    },
    [],
  );

  const valid = !!source && arrows.length > 0 && arrows.every((arrow) => arrow.answer.trim());
  const active = arrows.find((a) => a.id === selected);
  const activeName = active ? imageMarkName(active, arrows.indexOf(active)) : "";
  const patch = (id: string, change: Partial<Arrow>) =>
    setArrows((list) => list.map((a) => (a.id === id ? { ...a, ...change } : a)));

  function start(mode: "edit" | "study" | "explore") {
    setMode(mode);
    setNotice("");
  }

  async function save() {
    try {
      const cards = arrows.map(({ id: _id, answer, ...annotation }, index) => ({
        front: imageMarkName(annotation, index),
        back: answer.trim(),
        area: "",
        subject: "",
        tags: [],
        difficulty: null,
        annotation,
      }));
      let image: string;
      if (source === example) {
        const canvas = document.createElement("canvas");
        canvas.width = 720;
        canvas.height = 480;
        const original = new Image();
        original.src = example;
        await original.decode();
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Não foi possível preparar a imagem de exemplo.");
        context.drawImage(original, 0, 0, canvas.width, canvas.height);
        image = canvas.toDataURL("image/png");
      } else {
        image = source;
      }
      await onSave(image, cards);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível salvar.");
    }
  }

  async function chooseFile(file?: File) {
    if (!file) return;
    if (!isSafeLocalFile(file)) {
      setNotice("Use uma imagem PNG, JPEG ou WebP de até 10 MB.");
      return;
    }
    const id = ++uploadGeneration.current;
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const img = new Image();
      img.src = url;
      await img.decode();
      if (!img.naturalWidth || !img.naturalHeight) throw new Error();
      if (uploadGeneration.current !== id) return;
      setSource(url);
      setArrows([]);
      setSelected("");
      setTool("arrow");
      start("edit");
      setNotice("Imagem pronta. Arraste da estrutura até a posição do quadrado.");
    } catch {
      if (uploadGeneration.current === id) setNotice("Não foi possível abrir essa imagem.");
    }
  }

  function resetExample() {
    uploadGeneration.current += 1;
    setSource(example);
    setArrows(sample);
    setSelected(sample[0].id);
    setTool("arrow");
    start("edit");
  }

  function calc(event: PointerEvent<HTMLDivElement>): Point {
    const r = event.currentTarget.getBoundingClientRect();
    return {
      x: clamp((event.clientX - r.left) / r.width),
      y: clamp((event.clientY - r.top) / r.height),
    };
  }

  function commit() {
    inProgress.current = null;
    setDraft(null);
  }

  const handlers =
    mode === "edit"
      ? {
          onPointerDown(event: PointerEvent<HTMLDivElement>) {
            if (!event.isPrimary || event.button !== 0 || (tool === "mask" && !active)) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            const start = calc(event);
            const d = { tool, pointerId: event.pointerId, start, end: start };
            inProgress.current = d;
            setDraft(d);
          },
          onPointerMove(event: PointerEvent<HTMLDivElement>) {
            const d = inProgress.current;
            if (d?.pointerId !== event.pointerId) return;
            setDraft({ ...d, end: calc(event) });
          },
          onPointerUp(event: PointerEvent<HTMLDivElement>) {
            const d = inProgress.current;
            if (d?.pointerId !== event.pointerId) return;
            const end = calc(event);
            commit();
            if (d.tool === "arrow") {
              if (hasSpan(d.start, end))
                addMark(
                  { tip: d.start, label: end },
                  "Seta adicionada. Escreva a resposta abaixo.",
                );
              return;
            }
            const mask = rectangle(d.start, end);
            if (mask.width <= 0.01 || mask.height <= 0.01) return;
            if (d.tool === "mask-only") {
              addMark(imageMaskOnly(mask), "Máscara adicionada. Escreva a resposta abaixo.");
            } else if (active) {
              patch(active.id, active.maskOnly ? imageMaskOnly(mask) : { mask });
              setNotice(
                active.maskOnly ? "Máscara redesenhada." : "Máscara adicionada à seta selecionada.",
              );
            }
          },
          onPointerCancel: commit,
        }
      : undefined;

  function addMark(annotation: ImageAnnotation, message: string) {
    const id = `local-${++nextId.current}`;
    setArrows((list) => [...list, { ...annotation, id, answer: "" }]);
    setSelected(id);
    setNotice(message);
  }

  const pill = (pressed: boolean) => (pressed ? primary : control);

  return (
    <section className="min-w-0 space-y-4" aria-labelledby="image-flashcard-preview">
      <header className="flex min-w-0 flex-wrap items-end justify-between gap-2 border-b border-border pb-3">
        <div className="min-w-0">
          {mode !== "edit" && (
            <button type="button" className="study-back-link mb-2" onClick={() => start("edit")}>
              ← Voltar ao editor
            </button>
          )}
          <h2 id="image-flashcard-preview" className="study-title">
            Flashcard por imagem
          </h2>
        </div>
        {mode !== "edit" && <span className="text-xs text-muted-foreground">Prévia local</span>}
      </header>
      {mode !== "edit" && (
        <FlashcardImageSession
          key={mode}
          source={source}
          arrows={arrows}
          eligibleIds={mode === "study" ? arrows.map((a) => a.id) : []}
          preview={mode}
        />
      )}
      {mode === "edit" ? (
        <div className="flex flex-wrap gap-2">
          <label
            className={`${control} inline-flex cursor-pointer items-center focus-within:outline-2 focus-within:outline-ring`}
          >
            Escolher imagem
            <input
              className="sr-only"
              aria-label="Escolher imagem do flashcard"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                void chooseFile(file);
              }}
            />
          </label>
          <button type="button" className={control} onClick={resetExample}>
            Usar exemplo
          </button>
        </div>
      ) : null}

      <>
        {mode === "edit" && source && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Ferramentas de anotação">
              <button
                type="button"
                aria-pressed={tool === "arrow"}
                className={pill(tool === "arrow")}
                onClick={() => setTool("arrow")}
              >
                Desenhar seta
              </button>
              <button
                type="button"
                aria-pressed={tool === "mask"}
                disabled={!active}
                className={pill(tool === "mask")}
                onClick={() => setTool("mask")}
              >
                {active?.maskOnly ? "Redesenhar máscara" : "Desenhar máscara"}
              </button>
              <button
                type="button"
                aria-pressed={tool === "mask-only"}
                className={pill(tool === "mask-only")}
                onClick={() => setTool("mask-only")}
              >
                Desenhar só máscara
              </button>
            </div>
            <p className="text-sm text-muted-foreground">
              {tool === "arrow"
                ? "Arraste da estrutura até onde quer colocar o quadrado."
                : "Arraste sobre a área da imagem que quer cobrir."}
            </p>
            <FlashcardImage
              source={source}
              arrows={arrows}
              activeId={active?.id}
              revealed={[]}
              plain={false}
              editing
              draft={draft}
              handlers={handlers}
              onReveal={() => {}}
            />
          </>
        )}
      </>

      {mode === "edit" ? (
        <>
          <div role="group" aria-label="Marcações da imagem" className="flex flex-wrap gap-2">
            {arrows.map((a, i) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={a.id === selected}
                className={pill(a.id === selected)}
                onClick={() => {
                  setSelected(a.id);
                  setNotice("");
                }}
              >
                {imageMarkName(a, i)}
              </button>
            ))}
          </div>
          {active && (
            <div className="rounded-lg border border-border bg-card p-3">
              <label className="grid gap-1 text-sm text-muted-foreground">
                Resposta da {activeName.toLowerCase()}
                <input
                  className="field"
                  value={active.answer}
                  onChange={(e) => patch(active.id, { answer: e.target.value })}
                  placeholder="O que deve aparecer ao revelar?"
                />
              </label>
              {!active.maskOnly && (
                <FlashcardArrowColor
                  key={active.id}
                  initialColor={active.color}
                  onChange={(color) => patch(active.id, { color })}
                />
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {active.mask && !active.maskOnly && (
                  <button
                    type="button"
                    className={control}
                    onClick={() => patch(active.id, { mask: undefined })}
                  >
                    Remover máscara
                  </button>
                )}
                <button
                  type="button"
                  className={control}
                  onClick={() => {
                    const rest = arrows.filter((a) => a.id !== active.id);
                    setArrows(rest);
                    setSelected(rest[0]?.id ?? "");
                    setTool("arrow");
                    setNotice("");
                  }}
                >
                  {active.maskOnly ? "Remover máscara" : "Remover seta"}
                </button>
              </div>
            </div>
          )}
          {source && (
            <p className="text-sm text-muted-foreground">
              {arrows.length} {arrows.length === 1 ? "flashcard" : "flashcards"} nesta imagem.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primary}
              disabled={!valid || saving}
              onClick={() => void save()}
            >
              {saving
                ? "Salvando…"
                : addingToDeck
                  ? "Salvar imagem no baralho"
                  : "Salvar baralho por imagem"}
            </button>
            <button
              type="button"
              className={control}
              disabled={!valid}
              onClick={() => start("study")}
            >
              Testar revisão
            </button>
            <button
              type="button"
              className={control}
              disabled={!valid}
              onClick={() => start("explore")}
            >
              Explorar imagem
            </button>
          </div>
        </>
      ) : null}
      <p role="status" className="text-sm text-muted-foreground">
        {notice}
      </p>
    </section>
  );
}

export function ImageFlashcardStudy({
  source,
  cards,
  eligibleIds,
  sessionRatings,
  onRate,
  focusMode = false,
}: {
  source: string;
  cards: Flashcard[];
  eligibleIds: string[];
  sessionRatings: Record<string, SrsRating>;
  onRate: (card: Flashcard, rating: SrsRating) => void;
  focusMode?: boolean;
}) {
  const ordered = [...cards].sort((a, b) => (a.image_position ?? 0) - (b.image_position ?? 0));
  const arrows = ordered.flatMap((card) =>
    card.image_annotation ? [{ ...card.image_annotation, id: card.id, answer: card.back }] : [],
  );
  const labels: Record<SrsRating, Rating> = {
    nao_sei: "Não sei",
    dificil: "Dificuldade",
    sei: "Sei",
  };
  const savedRatings = Object.fromEntries(
    eligibleIds.flatMap((id) => {
      const rating = sessionRatings[id];
      return rating ? [[id, labels[rating]]] : [];
    }),
  );
  return (
    <FlashcardImageSession
      source={source}
      arrows={arrows}
      eligibleIds={eligibleIds}
      cards={ordered}
      savedRatings={savedRatings}
      focusMode={focusMode}
      onRate={(id, rating) => {
        const card = ordered.find((item) => item.id === id);
        if (card) onRate(card, srsRating[rating]);
      }}
    />
  );
}

function FlashcardImageSession({
  source,
  arrows,
  eligibleIds,
  cards,
  preview,
  savedRatings,
  onRate,
  focusMode = false,
}: {
  source: string;
  arrows: Arrow[];
  eligibleIds: string[];
  cards?: Flashcard[];
  preview?: "study" | "explore";
  savedRatings?: Record<string, Rating>;
  onRate?: (id: string, rating: Rating) => void;
  focusMode?: boolean;
}) {
  const [plain, setPlain] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(
    () => (fullscreen ? registerNativeBack(() => setFullscreen(false)) : undefined),
    [fullscreen],
  );
  useEffect(() => {
    if (!focusMode) return;
    function fullscreenKey(event: KeyboardEvent) {
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.key.toLowerCase() !== "f" ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        target?.closest("input, textarea, select, [contenteditable=true]") ||
        (!fullscreen && document.querySelector('[role="dialog"]'))
      )
        return;
      event.preventDefault();
      setFullscreen((value) => !value);
    }
    window.addEventListener("keydown", fullscreenKey);
    return () => window.removeEventListener("keydown", fullscreenKey);
  }, [focusMode, fullscreen]);
  const [revealed, setRevealed] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string>();
  const [localRatings, setRatings] = useState<Record<string, Rating>>({});
  const ratings = savedRatings ?? localRatings;
  const rated = useRef(new Set<string>());
  const activeIndex = arrows.findIndex((arrow) => arrow.id === activeId);
  const activeArrow = arrows[activeIndex];
  const activeName = activeArrow ? imageMarkName(activeArrow, activeIndex) : "";
  const activeCard = cards?.find((card) => card.id === activeId);
  const ratedCount = Object.keys(ratings).length;
  const exploring = preview === "explore";

  function reveal(id: string) {
    setActiveId(id);
    setRevealed((list) => (list.includes(id) ? list : [...list, id]));
  }

  const viewControls = (
    <>
      <button
        type="button"
        className={control}
        aria-pressed={plain}
        onClick={() => setPlain((value) => !value)}
      >
        {focusMode &&
          (plain ? (
            <Eye className="size-4" aria-hidden="true" />
          ) : (
            <EyeOff className="size-4" aria-hidden="true" />
          ))}
        {!plain
          ? "Só imagem"
          : arrows.some((arrow) => arrow.maskOnly)
            ? "Mostrar marcações"
            : "Mostrar setas"}
      </button>
      {!plain && (
        <button
          type="button"
          className={control}
          disabled={!revealed.length}
          onClick={() => {
            setRevealed([]);
            setActiveId(undefined);
          }}
        >
          {focusMode && <RotateCcw className="size-4" aria-hidden="true" />} Fechar todas
        </button>
      )}
    </>
  );

  const grade = useCallback(
    (rating: Rating) => {
      if (
        !activeId ||
        plain ||
        !revealed.includes(activeId) ||
        !eligibleIds.includes(activeId) ||
        ratings[activeId] ||
        rated.current.has(activeId)
      )
        return;
      rated.current.add(activeId);
      if (onRate) onRate(activeId, rating);
      else setRatings((previous) => ({ ...previous, [activeId]: rating }));
    },
    [activeId, plain, revealed, eligibleIds, ratings, onRate],
  );

  useEffect(() => {
    if (
      !focusMode ||
      fullscreen ||
      plain ||
      !activeId ||
      !revealed.includes(activeId) ||
      !eligibleIds.includes(activeId) ||
      ratings[activeId]
    )
      return;
    function handleRatingKey(event: KeyboardEvent) {
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")
      )
        return;
      const rating = ({ "1": "Não sei", "2": "Dificuldade", "3": "Sei" } as Record<string, Rating>)[
        event.key
      ];
      if (!rating) return;
      event.preventDefault();
      grade(rating);
    }
    window.addEventListener("keydown", handleRatingKey);
    return () => window.removeEventListener("keydown", handleRatingKey);
  }, [focusMode, fullscreen, plain, activeId, revealed, eligibleIds, ratings, grade]);

  const progress = exploring ? (
    <p className="text-sm text-muted-foreground">Explorar sem avaliação</p>
  ) : (
    <div>
      <div
        role="status"
        className="flex flex-wrap justify-between gap-1 text-sm tabular-nums text-muted-foreground"
      >
        <span>
          {ratedCount} de {eligibleIds.length} avaliadas
        </span>
        <span>{Object.values(ratings).filter((r) => r === "Sei").length} sei</span>
      </div>
      <div className="progress-track mt-1" aria-hidden="true">
        <div
          className="progress-fill"
          style={{ width: percent(ratedCount / Math.max(eligibleIds.length, 1)) }}
        />
      </div>
    </div>
  );
  const diagram = (
    <Dialog.Root open={fullscreen} onOpenChange={setFullscreen}>
      {!focusMode && (
        <div aria-hidden={fullscreen || undefined}>
          <FlashcardImage
            source={source}
            arrows={arrows}
            activeId={activeId}
            revealed={revealed}
            plain={plain}
            editing={false}
            onReveal={reveal}
          />
        </div>
      )}
      <div className={focusMode ? "fc-image-controls" : "flex flex-wrap gap-2"}>
        <Dialog.Trigger asChild>
          <button type="button" className={control}>
            <Maximize2 className="size-4" aria-hidden="true" /> Tela cheia
          </button>
        </Dialog.Trigger>
        {viewControls}
      </div>
      {focusMode && (
        <div className="fc-image-display" aria-hidden={fullscreen || undefined}>
          <FlashcardImage
            source={source}
            arrows={arrows}
            activeId={activeId}
            revealed={revealed}
            plain={plain}
            focusMode
            editing={false}
            onReveal={reveal}
          />
        </div>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[99] bg-background" />
        <Dialog.Content
          className={`fixed inset-x-0 top-0 z-[100] flex h-dvh min-w-0 flex-col overflow-hidden bg-background text-foreground ${focusMode ? "fc-review-dialog" : ""}`}
        >
          <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <Dialog.Title className="text-sm font-semibold">Imagem do flashcard</Dialog.Title>
            <Dialog.Description className="sr-only">
              As setas e máscaras mantêm o estado da revisão.
            </Dialog.Description>
            <Dialog.Close type="button" className="quiet-action size-11" aria-label="Fechar imagem">
              <X aria-hidden="true" />
            </Dialog.Close>
          </header>
          <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-2">
            <FlashcardImage
              source={source}
              arrows={arrows}
              activeId={activeId}
              revealed={revealed}
              plain={plain}
              fullscreen
              focusMode={focusMode}
              editing={false}
              onReveal={reveal}
            />
          </div>
          <footer className="flex shrink-0 flex-wrap justify-center gap-2 border-t border-border px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            {viewControls}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
  const evaluation = !plain && !exploring && (
    <>
      {activeId && revealed.includes(activeId) ? (
        <div className="space-y-1.5">
          {ratings[activeId] ? (
            <p className="text-sm text-muted-foreground">
              {activeName} avaliada: <strong>{ratings[activeId]}</strong>
            </p>
          ) : (
            eligibleIds.includes(activeId) && (
              <>
                <p
                  className={
                    focusMode
                      ? "text-left text-sm font-semibold"
                      : "text-center text-xs text-muted-foreground"
                  }
                >
                  {focusMode
                    ? `${activeArrow?.answer} · ${activeName} selecionada`
                    : `Avaliar ${activeName.toLowerCase()}`}
                </p>
                <div
                  role="group"
                  aria-label={activeArrow?.maskOnly ? "Avaliar esta máscara" : "Avaliar esta seta"}
                  className={focusMode ? "fc-review-ratings" : "fc-rate grid grid-cols-3 gap-2"}
                >
                  {(["Não sei", "Dificuldade", "Sei"] as Rating[]).map((rating) =>
                    focusMode ? (
                      <button
                        key={rating}
                        type="button"
                        className="fc-review-rating"
                        data-rating={
                          rating === "Não sei" ? "bad" : rating === "Dificuldade" ? "hard" : "good"
                        }
                        onClick={() => grade(rating)}
                      >
                        <span className="fc-rating-icon" aria-hidden="true">
                          {rating === "Não sei" ? (
                            <X className="size-5" />
                          ) : rating === "Dificuldade" ? (
                            <Minus className="size-5" />
                          ) : (
                            <Check className="size-5" />
                          )}
                        </span>
                        <span className="fc-rating-text">
                          <strong>{rating === "Dificuldade" ? "Tenho dificuldade" : rating}</strong>
                          {activeCard && (
                            <small>
                              {reviewIntervalLabel(
                                {
                                  intervalDays: activeCard.interval_days,
                                  ease: activeCard.ease,
                                  reps: activeCard.reps,
                                  mastery: activeCard.mastery,
                                },
                                srsRating[rating],
                              )}
                            </small>
                          )}
                        </span>
                        <kbd aria-hidden="true">
                          {rating === "Não sei" ? "1" : rating === "Dificuldade" ? "2" : "3"}
                        </kbd>
                      </button>
                    ) : (
                      <button
                        key={rating}
                        type="button"
                        className={`chip min-h-11 ${ratingStyle[rating]}`}
                        onClick={() => grade(rating)}
                      >
                        {rating}
                      </button>
                    ),
                  )}
                </div>
              </>
            )
          )}
          {activeCard && (
            <p className="text-sm text-muted-foreground">
              {MASTERY_LABEL[activeCard.mastery]}
              {activeCard.next_due &&
                ` · próxima revisão ${new Date(activeCard.next_due).toLocaleDateString("pt-BR")}`}
            </p>
          )}
        </div>
      ) : (
        <div className="text-sm text-muted-foreground">
          <p>
            {focusMode
              ? "Selecione uma marcação para revelar a resposta."
              : "Toque em qualquer quadrado para revelar a resposta."}
          </p>
          {focusMode && (
            <p className="mt-1 text-xs">
              A imagem permanece estável. Avalie cada estrutura separadamente.
            </p>
          )}
        </div>
      )}
      {preview === "study" && ratedCount === arrows.length && (
        <button
          type="button"
          className={primary}
          onClick={() => {
            rated.current.clear();
            setRatings({});
            setRevealed([]);
            setActiveId(undefined);
          }}
        >
          Reiniciar revisão
        </button>
      )}
    </>
  );

  if (!focusMode)
    return (
      <>
        {progress}
        {diagram}
        {evaluation}
      </>
    );
  const hasArrows = arrows.some((arrow) => !arrow.maskOnly);
  const hasMasks = arrows.some((arrow) => arrow.mask);
  const title = hasArrows && hasMasks ? "Setas e máscaras" : hasMasks ? "Máscaras" : "Setas";
  return (
    <section className="fc-image-focus-frame" aria-label={title}>
      <div className="fc-image-focus-inner">
        <header className="fc-image-title">
          <span className="fc-card-badge">
            <BookOpen className="size-6" aria-hidden="true" />
          </span>
          <h2 className="fc-face-label">{title}</h2>
        </header>
        {diagram}
        <div className="fc-image-evaluation">{evaluation}</div>
        <div className="sr-only">{progress}</div>
      </div>
    </section>
  );
}
