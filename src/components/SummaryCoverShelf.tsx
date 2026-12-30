import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Ellipsis, Check } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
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
function Artwork({
  area,
  design,
  tone,
}: {
  area: string;
  design: number;
  tone: number;
}) {
  const { d, t, motif } = coverArt(area, design, tone);
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox={coverManifest.viewBox}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor={t.from} />
          <stop offset="1" stopColor={t.to} />
        </linearGradient>
      </defs>
      <rect width="160" height="84" fill={`url(#${id})`} />
      <g
        fill="none"
        stroke={coverManifest.ink}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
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
}
function useCoverImage(
  userId: string | null,
  cover: SummaryCover | undefined,
  visible: boolean,
) {
  const { data } = useQuery({
    queryKey: [
      "summary-cover-media",
      userId,
      cover?.summary_id,
      cover?.revision,
    ],
    enabled: visible && !!userId && !!cover?.image_path,
    gcTime: 5 * 60_000,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.storage
        .from(coverBucket)
        .download(cover!.image_path!);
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
  return url;
}
function CoverFace({
  row,
  cover,
  userId,
  image,
  design,
  tone,
}: {
  row: CoveredSummary;
  cover?: SummaryCover | undefined;
  userId: string | null;
  image?: string | undefined;
  design?: number;
  tone?: number;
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
  const url = useCoverImage(userId, cover, visible);
  return (
    <span ref={ref} className="summary-cover-face">
      <Artwork
        area={row.area}
        design={design ?? cover?.design ?? defaultSummaryCover(row.id).design}
        tone={tone ?? cover?.tone ?? defaultSummaryCover(row.id).tone}
      />
      {(image || url) && (
        <img alt="" src={image || url} loading="lazy" decoding="async" />
      )}
      <span className="summary-cover-gradient" aria-hidden="true" />
      <span className="summary-cover-label">Resumo</span>
      <span className="summary-cover-title">{row.title}</span>
    </span>
  );
}
function CoverEditor({
  row,
  cover,
  userId,
  onClose,
}: {
  row: CoveredSummary;
  cover?: SummaryCover | undefined;
  userId: string;
  onClose: () => void;
}) {
  const [design, setDesign] = useState(
      cover?.design ?? defaultSummaryCover(row.id).design,
    ),
    [tone, setTone] = useState(cover?.tone ?? defaultSummaryCover(row.id).tone),
    [path, setPath] = useState(cover?.image_path ?? null),
    [mode, setMode] = useState<"standard" | "upload">(
      path ? "upload" : "standard",
    );
  const [file, setFile] = useState<File>(),
    [blob, setBlob] = useState<Blob>(),
    [preview, setPreview] = useState<string>(),
    [x, setX] = useState(0.5),
    [y, setY] = useState(0.5),
    [busy, setBusy] = useState(false),
    [cropBusy, setCropBusy] = useState(false);
  const invalidate = useInvalidateSummaryCovers(userId);
  useEffect(() => {
    if (!file) {
      setBlob(undefined);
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
      await saveSummaryCover(
        userId,
        row.id,
        cover,
        reset ? defaultSummaryCover(row.id).design : design,
        reset ? defaultSummaryCover(row.id).tone : tone,
        reset || mode === "standard" ? null : path,
        reset || mode === "standard" ? undefined : blob,
      );
      await invalidate();
      toast.success("Capa atualizada.");
      onClose();
    } catch (e) {
      const error = e as { code?: string; message?: string };
      if (error.code === "40001") {
        await invalidate();
        toast.error("A capa foi alterada em outro aparelho. Abra novamente.");
        onClose();
      } else toast.error(error.message ?? "Não foi possível salvar a capa.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className={`summary-cover-dialog max-h-[95vh] overflow-auto ${mode === "upload" ? "sm:max-w-xl" : "sm:max-w-4xl"}`}
      >
        <DialogHeader>
          <DialogTitle>Escolher capa · {row.area || "Resumo"}</DialogTitle>
          <DialogDescription>
            10 desenhos temáticos e 10 tonalidades. Escolha a combinação ou
            envie sua imagem.
          </DialogDescription>
        </DialogHeader>
        <div
          className={`summary-cover-editor ${mode === "upload" ? "summary-cover-upload" : ""}`}
        >
          <div className="min-w-0 space-y-3">
            <CoverFace
              row={row}
              userId={userId}
              cover={mode === "upload" && !file ? cover : undefined}
              design={design}
              tone={tone}
              image={mode === "upload" ? preview : undefined}
            />
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant={mode === "standard" ? "default" : "outline"}
                onClick={() => setMode("standard")}
              >
                Capas padrão
              </Button>
              <Button
                variant={mode === "upload" ? "default" : "outline"}
                onClick={() => setMode("upload")}
              >
                Enviar imagem
              </Button>
            </div>
            {mode === "standard" ? (
              <>
                <p className="text-sm font-medium">Tonalidade · 10 opções</p>
                <div className="summary-cover-tones">
                  {coverManifest.tones.map((t, i) => (
                    <button
                      key={t.name}
                      type="button"
                      aria-pressed={tone === i + 1}
                      aria-label={t.name}
                      title={t.name}
                      style={{
                        background: `linear-gradient(135deg,${t.from},${t.to})`,
                      }}
                      onClick={() => setTone(i + 1)}
                    >
                      {tone === i + 1 && <Check size={16} />}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {coverManifest.tones[tone - 1]?.name} · 100 combinações
                </p>
              </>
            ) : (
              <div className="space-y-2">
                <label className="block text-sm">
                  Imagem própria{" "}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="field mt-1 w-full"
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
                      />
                    </label>
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  Recorte 16:10, sem alterar o arquivo original.
                </p>
              </div>
            )}
          </div>
          {mode === "standard" && (
            <div className="summary-cover-options">
              {coverManifest.designs.map((d, i) => (
                <button
                  type="button"
                  key={d.name}
                  aria-pressed={design === i + 1}
                  aria-label={`Capa ${i + 1} · ${d.name}`}
                  onClick={() => setDesign(i + 1)}
                >
                  <Artwork area={row.area} design={i + 1} tone={tone} />
                  <span>
                    {String(i + 1).padStart(2, "0")} · {d.name}
                  </span>
                  {design === i + 1 && (
                    <Check className="summary-cover-selected" size={18} />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          A capa é sincronizada entre seus aparelhos sem modificar o texto do
          resumo.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void save(true)}
          >
            Voltar à padrão
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={
              busy ||
              (mode === "upload" && (cropBusy || (!blob && (!path || !!file))))
            }
            onClick={() => void save()}
          >
            {busy ? "Salvando…" : "Salvar capa"}
          </Button>
        </div>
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
  const move = (n: number) =>
    ref.current?.scrollBy({ left: n * step(), behavior: behavior() });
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
            (e.currentTarget.scrollLeft +
              Math.max(-size, Math.min(size, d.vel * 150))) /
              size,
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
        (r) =>
          ((groupBy === "subject" ? r.subject : r.area) ||
            "Sem classificação") === expanded,
      )
    )
      setExpanded(null);
  }, [rows, expanded, groupBy]);
  const groups = useMemo(() => {
    const map = new Map<string, CoveredSummary[]>();
    for (const r of rows) {
      const k =
        (groupBy === "subject" ? r.subject : r.area) || "Sem classificação";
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
                own =
                  row.user_id !== undefined
                    ? row.user_id === userId
                    : owners.data?.has(row.id);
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
                              const b = document.getElementById(
                                `resumo-card-${row.id}`,
                              );
                              if (b instanceof HTMLButtonElement)
                                onOpen(row, b);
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
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {excerpt[row.id]}
                    </p>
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
