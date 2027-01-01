import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Ellipsis, Check, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ImageSkeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  coverArt,
  coverBucket,
  coverManifest,
  coverAreaName,
  resolveCoverArea,
  coverGalleryRows,
  galleryCoverUrl,
  galleryTextIsDark,
  coverTintOpacity,
  type CoverGalleryArea,
  defaultSummaryCover,
  cropCover,
  saveSummaryCover,
  useSummaryCovers,
  useSummaryCoverOwners,
  useInvalidateSummaryCovers,
  type SummaryCover,
} from "@/lib/summary-covers";

export type CoveredSummary = {
  id: string;
  title: string;
  area: string;
  subject: string;
  user_id?: string;
  updated_at?: string;
  is_public?: boolean;
  available?: boolean;
};
/** Key by src: never carry a previous load/error event into a different artwork. */
export function CoverLoadingImage({
  src,
  fallback,
  tint,
}: {
  src: string;
  fallback: ReactNode;
  tint?: ReactNode;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const active = useRef(false);
  const decoding = useRef(false);
  function reveal(img: HTMLImageElement) {
    if (decoding.current || !img.naturalWidth) return;
    decoding.current = true;
    const done = () => {
      if (active.current && ref.current === img)
        setStatus(img.naturalWidth > 0 ? "ready" : "error");
    };
    if (typeof img.decode === "function") {
      // Decode only a loaded image, never force a lazy offscreen fetch.
      void img.decode().then(done, done);
    } else done();
  }
  useLayoutEffect(() => {
    active.current = true;
    const img = ref.current;
    // Cache hits can complete before React receives the load event.
    if (img?.complete && img.naturalWidth > 0) reveal(img);
    return () => {
      active.current = false;
    };
  }, []);
  if (status === "error") return fallback;
  return (
    <>
      <img
        ref={ref}
        className="summary-cover-artwork"
        aria-hidden="true"
        alt=""
        src={src}
        width={768}
        height={480}
        loading="lazy"
        decoding="async"
        draggable={false}
        data-cover-loading={status === "loading" ? "" : undefined}
        onLoad={(event) => {
          if (event.currentTarget.naturalWidth > 0) reveal(event.currentTarget);
          else setStatus("error");
        }}
        onError={() => setStatus("error")}
      />
      {tint}
      {status === "loading" && <ImageSkeleton className="summary-cover-loading-skeleton" />}
    </>
  );
}
function Artwork({
  area,
  design,
  tone,
  coverArea,
  original = true,
  skeleton = false,
}: {
  area: string;
  design: number;
  tone: number;
  coverArea?: string | null | undefined;
  original?: boolean;
  skeleton?: boolean;
}) {
  const url = galleryCoverUrl(area, design, coverArea);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const { d, t, motif } = coverArt(
    coverAreaName(resolveCoverArea(area, coverArea)) || area,
    design,
    tone,
  );
  const id = useId();
  const fallback = (
    <svg aria-hidden="true" viewBox={coverManifest.viewBox} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor={t.from} />
          <stop offset="1" stopColor={t.to} />
        </linearGradient>
      </defs>
      <rect width="160" height="84" fill={`url(#${id})`} />
      <g fill="none" stroke={coverManifest.ink} strokeLinecap="round" strokeLinejoin="round">
        <path d={d.decoration} strokeWidth="1.1" opacity=".35" />
        <path
          d={motif}
          transform={`translate(${d.x} ${d.y}) scale(${d.scale})`}
          strokeWidth="2.2"
          opacity=".72"
        />
      </g>
    </svg>
  );
  const tint = !original && (
    <span
      className="summary-cover-tint"
      aria-hidden="true"
      style={{ backgroundColor: t.from, opacity: coverTintOpacity }}
    />
  );
  if (url && skeleton)
    return <CoverLoadingImage key={url} src={url} fallback={fallback} tint={tint} />;
  if (url && failedUrl !== url)
    return (
      <>
        <img
          className="summary-cover-artwork"
          aria-hidden="true"
          alt=""
          src={url}
          width={768}
          height={480}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailedUrl(url)}
        />
        {tint}
      </>
    );
  return fallback;
}
function useCoverImage(userId: string | null, cover: SummaryCover | undefined, visible: boolean, bucket: string) {
  const { data, isError } = useQuery({
    queryKey: ["summary-cover-media", bucket, userId, cover?.summary_id, cover?.revision],
    enabled: visible && !!userId && !!cover?.image_path,
    gcTime: 5 * 60_000,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(bucket).download(cover!.image_path!);
      if (error) throw error;
      return data;
    },
  });
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!data) {
      setUrl(undefined);
      return;
    }
    const next = URL.createObjectURL(data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [data]);
  return { url, pending: !!cover?.image_path && !url && !isError };
}
export function CoverFace({
  row,
  cover,
  userId,
  image,
  design,
  tone,
  coverArea,
  original,
  showTitle = true,
  previewPending = false,
  bucket = coverBucket,
  defaultCover,
}: {
  row: CoveredSummary;
  cover?: SummaryCover | undefined;
  userId: string | null;
  image?: string | undefined;
  design?: number;
  tone?: number;
  coverArea?: string | null | undefined;
  original?: boolean;
  showTitle?: boolean;
  previewPending?: boolean;
  bucket?: string;
  defaultCover?: {design:number;tone:number} | undefined;
}) {
  const ref = useRef<HTMLSpanElement>(null),
    [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "100px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { url, pending } = useCoverImage(userId, cover, visible, bucket);
  const fallback = defaultCover ?? defaultSummaryCover(row.id);
  const activeDesign = design ?? cover?.design ?? fallback.design;
  const activeArea = coverArea !== undefined ? coverArea : cover?.cover_area;
  const custom = image || url;
  const bitmap = !custom && galleryCoverUrl(row.area, activeDesign, activeArea);
  const darkText =
    bitmap &&
    galleryTextIsDark(
      row.area,
      activeDesign,
      activeArea,
      tone ?? cover?.tone ?? fallback.tone,
      original ?? cover?.cover_original ?? true,
    );
  return (
    <span
      ref={ref}
      className={`summary-cover-face${bitmap ? " summary-cover-bitmap" : ""}${darkText ? " summary-cover-light-art" : ""}${!showTitle ? " summary-cover-face-preview" : ""}`}
    >
      {!showTitle && !custom && (pending || previewPending) ? (
        <ImageSkeleton className="summary-cover-loading-skeleton" />
      ) : custom ? (
        !showTitle ? (
          <CoverLoadingImage
            key={custom}
            src={custom}
            fallback={
              <Artwork
                area={row.area}
                design={activeDesign}
                tone={tone ?? cover?.tone ?? fallback.tone}
                coverArea={activeArea}
                original={original ?? cover?.cover_original ?? true}
                skeleton
              />
            }
          />
        ) : (
          <img alt="" src={custom} loading="lazy" decoding="async" />
        )
      ) : (
        <Artwork
          area={row.area}
          design={activeDesign}
          tone={tone ?? cover?.tone ?? fallback.tone}
          coverArea={activeArea}
          original={original ?? cover?.cover_original ?? true}
          skeleton={!showTitle}
        />
      )}
      {showTitle && (
        <>
          <span className="summary-cover-gradient" aria-hidden="true" />
          <span className="summary-cover-label">Resumo</span>
          <span className="summary-cover-title">{row.title}</span>
        </>
      )}
    </span>
  );
}

function GalleryRail({
  area,
  selected,
  design,
  expanded,
  disabled,
  onExpand,
  onSelect,
}: {
  area: CoverGalleryArea;
  selected: string | null;
  design: number;
  expanded: boolean;
  disabled: boolean;
  onExpand: () => void;
  onSelect: (slug: string, design: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ prev: false, next: true });
  const update = () => {
    const el = ref.current;
    if (el)
      setBounds({
        prev: el.scrollLeft > 2,
        next: el.scrollLeft < el.scrollWidth - el.clientWidth - 3,
      });
  };
  useEffect(() => {
    update();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded]);
  function move(delta: number) {
    const el = ref.current;
    if (!el) return;
    const width = el.firstElementChild?.getBoundingClientRect().width ?? 170;
    const reduced =
      (typeof matchMedia !== "undefined" &&
        matchMedia("(prefers-reduced-motion: reduce)").matches) ||
      document.documentElement.dataset["motion"] === "Reduzido";
    el.scrollBy({ left: delta * (width + 10) * 2, behavior: reduced ? "auto" : "smooth" });
  }
  return (
    <section className="summary-gallery-section" aria-label={area.name}>
      <div className="summary-gallery-heading">
        <h3>{area.name}</h3>
        <div>
          <button
            type="button"
            className="summary-gallery-all"
            aria-expanded={expanded}
            onClick={onExpand}
          >
            {expanded ? "Voltar" : "Ver todas"}
          </button>
          {!expanded && (
            <div className="summary-gallery-arrows">
              <button
                type="button"
                disabled={!bounds.prev}
                onClick={() => move(-1)}
                aria-label={`Capas anteriores de ${area.name}`}
              >
                <ChevronLeft size={17} />
              </button>
              <button
                type="button"
                disabled={!bounds.next}
                onClick={() => move(1)}
                aria-label={`Próximas capas de ${area.name}`}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          )}
        </div>
      </div>
      <div
        className={`summary-gallery-rail${expanded ? " summary-gallery-grid" : ""}`}
        ref={ref}
        onScroll={update}
      >
        {Array.from({ length: 10 }, (_, index) => index + 1).map((slot) => {
          const active = selected === area.slug && design === slot;
          return (
            <button
              type="button"
              className="summary-gallery-tile"
              key={slot}
              aria-label={`${area.name} — capa ${slot}`}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onSelect(area.slug, slot)}
            >
              <Artwork area={area.name} coverArea={area.slug} design={slot} tone={1} original skeleton />
              {active && (
                <span className="summary-gallery-check" aria-hidden="true">
                  <Check size={15} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
function CoverTonePicker({
  tone,
  original,
  disabled,
  onPick,
  className,
}: {
  tone: number;
  original: boolean;
  disabled: boolean;
  onPick: (tone: number | null) => void;
  className?: string;
}) {
  return (
    <div
      className={`summary-gallery-tones ${className ?? ""}`}
      role="group"
      aria-label="Tonalidade"
    >
      <button
        type="button"
        aria-label="Arte original"
        title="Original"
        aria-pressed={original}
        disabled={disabled}
        onClick={() => onPick(null)}
      >
        <span className="summary-gallery-tone-dot summary-gallery-original" aria-hidden="true">
          {original && <Check size={14} />}
        </span>
      </button>
      {coverManifest.tones.map((t, i) => (
        <button
          type="button"
          key={t.name}
          aria-pressed={!original && tone === i + 1}
          aria-label={t.name}
          title={t.name}
          disabled={disabled}
          onClick={() => onPick(i + 1)}
        >
          <span
            className="summary-gallery-tone-dot"
            style={{ backgroundColor: t.from }}
            aria-hidden="true"
          >
            {!original && tone === i + 1 && <Check size={14} />}
          </span>
        </button>
      ))}
    </div>
  );
}

export function CoverEditor({
  row,
  cover,
  userId,
  onClose,
  adapter,
}: {
  row: CoveredSummary;
  cover?: SummaryCover | undefined;
  userId: string;
  onClose: () => void;
  adapter?: { bucket:string; defaultCover:{design:number;tone:number}; save:(...args:Parameters<typeof saveSummaryCover>)=>Promise<unknown>; invalidate:()=>Promise<unknown>; } | undefined;
}) {
  const fallback = adapter?.defaultCover ?? defaultSummaryCover(row.id);
  const [design, setDesign] = useState(cover?.design ?? fallback.design),
    [tone, setTone] = useState(cover?.tone ?? fallback.tone),
    [coverArea, setCoverArea] = useState(cover?.cover_area ?? null),
    [original, setOriginal] = useState(cover?.cover_original ?? true),
    [mode, setMode] = useState<"standard" | "upload">(cover?.image_path ? "upload" : "standard");
  const [file, setFile] = useState<File>(),
    [blob, setBlob] = useState<Blob>(),
    [preview, setPreview] = useState<string>(),
    [x, setX] = useState(0.5),
    [y, setY] = useState(0.5),
    [busy, setBusy] = useState(false),
    [cropBusy, setCropBusy] = useState(false),
    [search, setSearch] = useState(""),
    [expanded, setExpanded] = useState<string | null>(null);
  const invalidate = useInvalidateSummaryCovers(userId);
  const browse = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const activeArea = resolveCoverArea(row.area, coverArea);
  const rows = useMemo(() => coverGalleryRows(row.area, search), [row.area, search]);
  useEffect(() => {
    if (!file) {
      setBlob(undefined);
      setCropBusy(false);
      return;
    }
    let active = true;
    setCropBusy(true);
    setBlob(undefined);
    const timer = setTimeout(
      () =>
        void cropCover(file, x, y)
          .then((b) => {
            if (active) setBlob(b);
          })
          .catch((e) => {
            if (active) toast.error(e.message);
          })
          .finally(() => {
            if (active) setCropBusy(false);
          }),
      120,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [file, x, y]);
  useEffect(() => {
    if (!blob) {
      setPreview(undefined);
      return;
    }
    const url = URL.createObjectURL(blob);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  const save = async (reset = false) => {
    if (busy) return;
    setBusy(true);
    try {
      await (adapter?.save ?? saveSummaryCover)(
        userId,
        row.id,
        cover,
        reset ? fallback.design : design,
        reset ? fallback.tone : tone,
        reset || mode === "standard" ? null : (cover?.image_path ?? null),
        reset || mode === "standard" ? undefined : blob,
        reset ? null : coverArea,
        reset ? true : original,
      );
      await (adapter?.invalidate ?? invalidate)();
      toast.success("Capa atualizada.");
      onClose();
    } catch (e) {
      const error = e as { code?: string; message?: string };
      if (error.code === "40001" || error.code === "PT409") {
        await (adapter?.invalidate ?? invalidate)();
        toast.error("A capa foi alterada em outro aparelho. Abra novamente.");
        onClose();
      } else toast.error(error.message ?? "Não foi possível salvar a capa.");
    } finally {
      setBusy(false);
    }
  };
  function pickTone(value: number | null) {
    setOriginal(value === null);
    if (value !== null) setTone(value);
  }
  const toneControls = { tone, original, disabled: busy, onPick: pickTone };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className="summary-cover-dialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          heading.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="summary-gallery-header">
          <DialogTitle ref={heading} tabIndex={-1}>
            Escolher capa
          </DialogTitle>
          <DialogDescription>Explore as coleções de todas as especialidades.</DialogDescription>
        </DialogHeader>
        <div className="summary-gallery-content">
          <div className="summary-gallery-browse" ref={browse}>
            {mode === "standard" ? (
              <>
                <div className="summary-gallery-search">
                  <Search size={18} aria-hidden="true" />
                  <input
                    aria-label="Buscar uma área"
                    placeholder="Buscar uma área..."
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setExpanded(null);
                      if (browse.current) browse.current.scrollTop = 0;
                    }}
                  />
                  <span aria-live="polite">{rows.length * 10} capas</span>
                </div>
                {rows.length === 0 && (
                  <p className="summary-gallery-empty">Nenhuma área encontrada.</p>
                )}
                {rows.map((area) => (
                  <GalleryRail
                    key={area.slug}
                    area={area}
                    selected={activeArea}
                    design={design}
                    disabled={busy}
                    expanded={expanded === area.slug}
                    onExpand={() => setExpanded(expanded === area.slug ? null : area.slug)}
                    onSelect={(slug, slot) => {
                      setCoverArea(slug);
                      setDesign(slot);
                    }}
                  />
                ))}
              </>
            ) : (
              <div className="summary-gallery-upload">
                <h3>Imagem própria</h3>
                <label className="block text-sm">
                  Escolher arquivo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="field mt-1 w-full"
                    disabled={busy}
                    onChange={(e) => {
                      setFile(e.target.files?.[0]);
                      setX(0.5);
                      setY(0.5);
                    }}
                  />
                </label>
                {file && (
                  <>
                    <label className="block text-sm">
                      Enquadramento horizontal
                      <input
                        className="w-full"
                        type="range"
                        min="0"
                        max="1"
                        step=".01"
                        value={x}
                        onChange={(e) => setX(+e.target.value)}
                        disabled={busy}
                      />
                    </label>
                    <label className="block text-sm">
                      Enquadramento vertical
                      <input
                        className="w-full"
                        type="range"
                        min="0"
                        max="1"
                        step=".01"
                        value={y}
                        onChange={(e) => setY(+e.target.value)}
                        disabled={busy}
                      />
                    </label>
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  Recorte 16:10, sem alterar o arquivo original.
                </p>
                {cropBusy && (
                  <p role="status" className="text-sm text-muted-foreground">
                    Preparando imagem…
                  </p>
                )}
              </div>
            )}
          </div>
          <aside className="summary-gallery-sidebar">
            <p className="summary-gallery-preview-label">Capa selecionada</p>
            <CoverFace
              row={row}
              userId={userId}
              cover={mode === "upload" && !file ? cover : undefined}
              design={design}
              tone={tone}
              coverArea={coverArea}
              original={original}
              image={mode === "upload" ? preview : undefined}
              showTitle={false}
              previewPending={mode === "upload" && !!file && !preview && cropBusy}
              bucket={adapter?.bucket ?? coverBucket}
              defaultCover={adapter?.defaultCover}
            />
            <p className="summary-gallery-selection-name">
              {mode === "upload" ? "Imagem própria" : coverAreaName(activeArea) || "Padrão"}
            </p>
            {mode === "standard" && (
              <div className="summary-gallery-side-tones">
                <p>Tonalidade</p>
                <CoverTonePicker {...toneControls} />
                <small>Arte original ou escolha uma cor.</small>
              </div>
            )}
            <button
              type="button"
              className="summary-gallery-upload-button"
              disabled={busy}
              aria-label={mode === "standard" ? "Imagem própria" : "Voltar às capas"}
              onClick={() => setMode(mode === "standard" ? "upload" : "standard")}
            >
              {mode === "standard" ? (
                <>
                  <Plus size={17} />
                  <span className="summary-gallery-upload-full">Imagem própria</span>
                  <span className="summary-gallery-upload-short" aria-hidden="true">
                    Imagem
                  </span>
                </>
              ) : (
                <>
                  <ChevronLeft size={17} />
                  <span>Voltar às capas</span>
                </>
              )}
            </button>
            <p className="summary-gallery-side-hint">
              Escolha uma capa de qualquer área.
              <br />A escolha é sincronizada entre o site e o aplicativo.
            </p>
          </aside>
        </div>
        <footer className="summary-gallery-footer">
          {mode === "standard" && (
            <div className="summary-gallery-mobile-tones">
              <span>Tom</span>
              <CoverTonePicker {...toneControls} />
            </div>
          )}
          <div className="summary-gallery-footer-actions">
            <button
              type="button"
              className="summary-gallery-reset"
              disabled={busy}
              onClick={() => void save(true)}
            >
              Restaurar padrão
            </button>
            <p>{adapter ? "A capa não altera sua área de estudo." : "A capa não altera a classificação do resumo."}</p>
            <div>
              <Button variant="outline" disabled={busy} onClick={onClose}>
                Cancelar
              </Button>
              <Button
                disabled={
                  busy ||
                  (mode === "upload" && (cropBusy || (!blob && (!cover?.image_path || !!file))))
                }
                onClick={() => void save()}
              >
                {busy ? "Salvando…" : "Salvar capa"}
              </Button>
            </div>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
function Rail({
  label,
  rows,
  children,
  expanded,
  onExpand,
}: {
  label: string;
  rows: CoveredSummary[];
  children: ReactNode;
  expanded: boolean;
  onExpand: () => void;
}) {
  const ref = useRef<HTMLUListElement>(null),
    drag = useRef<{
      x: number;
      left: number;
      lastX: number;
      time: number;
      vel: number;
      moved: boolean;
    } | null>(null),
    skip = useRef(false);
  const [bounds, setBounds] = useState({ prev: false, next: false });
  const update = () => {
    const r = ref.current;
    if (r)
      setBounds({
        prev: r.scrollLeft > 2,
        next: r.scrollLeft < r.scrollWidth - r.clientWidth - 3,
      });
  };
  useEffect(() => {
    const r = ref.current;
    if (!r) return;
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(r);
    return () => ro.disconnect();
  }, [rows.length, expanded]);
  const step = () => {
    const r = ref.current;
    return (
      (r?.querySelector("li")?.getBoundingClientRect().width ?? 278) +
      (r ? parseFloat(getComputedStyle(r).gap) || 0 : 0)
    );
  };
  const behavior = (): ScrollBehavior =>
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset["motion"] === "Reduzido"
      ? "instant"
      : "smooth";
  const move = (n: number) => ref.current?.scrollBy({ left: n * step(), behavior: behavior() });
  const down = (e: PointerEvent<HTMLUListElement>) => {
    if (
      expanded ||
      e.pointerType !== "mouse" ||
      e.button !== 0 ||
      !(e.target instanceof Element) ||
      e.target.closest("[data-cover-menu]")
    )
      return;
    drag.current = {
      x: e.clientX,
      left: e.currentTarget.scrollLeft,
      lastX: e.clientX,
      time: performance.now(),
      vel: 0,
      moved: false,
    };
    skip.current = false;
  };
  const motion = (e: PointerEvent<HTMLUListElement>) => {
    const d = drag.current;
    if (!d || !(e.buttons & 1)) return;
    const now = performance.now();
    d.vel = (d.lastX - e.clientX) / Math.max(1, now - d.time);
    d.lastX = e.clientX;
    d.time = now;
    if (Math.abs(e.clientX - d.x) > 5) {
      d.moved = true;
      skip.current = true;
      e.currentTarget.classList.add("summary-cover-dragging");
      if (!e.currentTarget.hasPointerCapture(e.pointerId))
        e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.scrollLeft = d.left + d.x - e.clientX;
    }
  };
  const end = (e: PointerEvent<HTMLUListElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    e.currentTarget.classList.remove("summary-cover-dragging");
    if (d.moved) {
      const size = step(),
        target =
          Math.round(
            (e.currentTarget.scrollLeft + Math.max(-size, Math.min(size, d.vel * 150))) / size,
          ) * size;
      e.currentTarget.scrollTo({ left: target, behavior: behavior() });
      setTimeout(() => {
        skip.current = false;
      }, 0);
    }
  };
  return (
    <section className="min-w-0 space-y-2">
      <div className="summary-cover-rail-header">
        <h3>
          {label}{" "}
          <small>
            {rows.length} {rows.length === 1 ? "resumo" : "resumos"}
          </small>
        </h3>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={onExpand}>
            {expanded ? "Voltar à fileira" : "Ver todos"}
          </Button>
          {!expanded && (
            <>
              <Button
                className="summary-cover-arrow"
                size="icon"
                disabled={!bounds.prev}
                variant="outline"
                onClick={() => move(-1)}
                aria-label="Anterior"
              >
                <ChevronLeft />
              </Button>
              <Button
                className="summary-cover-arrow"
                size="icon"
                disabled={!bounds.next}
                variant="outline"
                onClick={() => move(1)}
                aria-label="Próximo"
              >
                <ChevronRight />
              </Button>
            </>
          )}
        </div>
      </div>
      <ul
        aria-label={label}
        ref={ref}
        className={expanded ? "summary-cover-grid" : "summary-cover-rail"}
        onScroll={update}
        onPointerDown={down}
        onPointerMove={motion}
        onPointerUp={end}
        onPointerCancel={end}
        onClickCapture={(e) => {
          if (skip.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {children}
      </ul>
    </section>
  );
}
export function SummaryCoverShelf({
  rows,
  userId,
  onOpen,
  onEdit,
  groupBy = "area",
  excerpt,
}: {
  rows: CoveredSummary[];
  userId: string | null;
  onOpen: (row: CoveredSummary, trigger: HTMLButtonElement) => void;
  onEdit?: (row: CoveredSummary) => void;
  groupBy?: "area" | "subject";
  excerpt?: Record<string, string> | undefined;
}) {
  const ids = rows.filter((r) => r.available !== false).map((r) => r.id);
  const query = useSummaryCovers(userId, ids);
  const missingOwnership = rows
    .filter((r) => r.user_id === undefined && r.available !== false)
    .map((r) => r.id);
  const owners = useSummaryCoverOwners(userId, missingOwnership);
  const [selected, setSelected] = useState<CoveredSummary | null>(null),
    [expanded, setExpanded] = useState<string | null>(null);
  useEffect(() => {
    if (
      expanded &&
      !rows.some(
        (r) => ((groupBy === "subject" ? r.subject : r.area) || "Sem classificação") === expanded,
      )
    )
      setExpanded(null);
  }, [rows, expanded, groupBy]);
  const groups = useMemo(() => {
    const map = new Map<string, CoveredSummary[]>();
    for (const r of rows) {
      const k = (groupBy === "subject" ? r.subject : r.area) || "Sem classificação";
      const list = map.get(k) ?? [];
      list.push(r);
      map.set(k, list);
    }
    return [...map];
  }, [rows, groupBy]);
  return (
    <div className="summary-cover-shelf space-y-5">
      {groups
        .filter(([k]) => !expanded || expanded === k)
        .map(([k, list]) => (
          <Rail
            key={k}
            label={k}
            rows={list}
            expanded={expanded === k}
            onExpand={() => setExpanded(expanded === k ? null : k)}
          >
            {list.map((row) => {
              const cover = query.data?.[row.id],
                own = row.user_id !== undefined ? row.user_id === userId : owners.data?.has(row.id);
              return (
                <li key={row.id} className="summary-cover-card">
                  <div className="relative">
                    <button
                      type="button"
                      id={`resumo-card-${row.id}`}
                      className="w-full text-left"
                      disabled={row.available === false}
                      onClick={(e) => onOpen(row, e.currentTarget)}
                      aria-label={`Abrir resumo ${row.title}`}
                    >
                      <CoverFace row={row} cover={cover} userId={userId} />
                    </button>
                    <span className="summary-cover-menu" data-cover-menu>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Ações para ${row.title}`}
                          >
                            <Ellipsis />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => {
                              const b = document.getElementById(`resumo-card-${row.id}`);
                              if (b instanceof HTMLButtonElement) onOpen(row, b);
                            }}
                            disabled={row.available === false}
                          >
                            Abrir resumo
                          </DropdownMenuItem>
                          {onEdit && (
                            <DropdownMenuItem onSelect={() => onEdit(row)}>
                              Editar resumo
                            </DropdownMenuItem>
                          )}
                          {own && query.isSuccess && (
                            <DropdownMenuItem onSelect={() => setSelected(row)}>
                              Editar capa
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </span>
                  </div>
                  <div className="summary-cover-meta">
                    <span>
                      {row.subject || row.area}
                      {row.available === false ? " · Indisponível" : ""}
                    </span>
                    {row.updated_at && (
                      <time dateTime={row.updated_at}>
                        {new Date(row.updated_at).toLocaleDateString("pt-BR", {
                          day: "numeric",
                          month: "short",
                        })}
                      </time>
                    )}
                  </div>
                  {excerpt?.[row.id] && (
                    <p className="text-xs text-muted-foreground line-clamp-2">{excerpt[row.id]}</p>
                  )}
                </li>
              );
            })}
          </Rail>
        ))}
      {selected && userId && (
        <CoverEditor
          key={selected.id}
          row={selected}
          cover={query.data?.[selected.id]}
          userId={userId}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
