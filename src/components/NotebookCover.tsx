import { readNotebookPreset, type CoverColor, type CoverPreset } from "@/lib/notebook-cover-presets";
import { isNativeShell } from "@/lib/platform";
import { BookOpen, Bookmark, Save } from "lucide-react";
import { useState } from "react";
import { useNotebookCover } from "@/lib/notebooks";
import { cn } from "@/lib/utils";

export const NOTEBOOK_COVER_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const NOTEBOOK_COVER_MAX_BYTES = 2 * 1024 * 1024;

type NotebookCoverVariant = "default" | "gallery";

export const notebookGalleryCardClass =
  isNativeShell ? "overflow-hidden rounded-xl border border-border bg-card text-card-foreground motion-safe:transition-[translate,border-color,box-shadow] motion-safe:duration-150 [@media(hover:hover)]:hover:border-ring/60 [@media(hover:hover)]:motion-safe:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-md focus-within:border-ring/60" : "rounded-2xl border border-transparent bg-transparent text-card-foreground motion-safe:transition-[translate,border-color] motion-safe:duration-150 [@media(hover:hover)]:motion-safe:hover:-translate-y-1 focus-within:border-ring/60";

export const notebookGalleryTitleClass =
  "font-display text-lg leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-xl";

const coverPalette: Record<CoverColor, string> = {
  vinho: "border-[#7E3443]/60 bg-gradient-to-br from-[#612230] via-[#45232E] to-[#271017] text-[#F4E6E8]",
  vermelho: "border-[#AA424D]/60 bg-gradient-to-br from-[#AF3542] via-[#852531] to-[#4E1420] text-[#F4E6E8]",
  creme: "border-[#F5E6D6]/70 bg-gradient-to-br from-[#F0DEC9] via-[#E5CCB4] to-[#CFAF93] text-[#5D242E]",
  preto: "border-[#5C555B]/60 bg-gradient-to-br from-[#3B373D] via-[#29262C] to-[#171519] text-[#F4E6E8]",
};

const galleryCoverFrameClass = "relative grid aspect-[4/4.3] w-full place-items-center px-3 pt-2 pb-4";
const galleryCoverFaceClass = "relative h-full w-full max-w-[11.5rem]";

export function NotebookCover({ src, isDefault = false, variant = "default", choice, compact = false }: {
  src: string | null | undefined;
  isDefault?: boolean;
  variant?: NotebookCoverVariant | undefined;
  choice?: CoverPreset;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const showImage = !!src && src !== failed;
  if (isNativeShell && variant === "gallery") {
    const Icon = isDefault ? Save : BookOpen;
    return (
      <div className="relative grid aspect-[16/10] w-full place-items-center overflow-hidden border-b border-border bg-muted">
        {showImage ? (
          <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
            onError={() => setFailed(src)} />
        ) : (
          <div aria-hidden="true" data-default-notebook-cover={isDefault || undefined} className={cn(
            "absolute inset-0 grid place-items-center",
            isDefault ? "bg-accent text-primary-text" : "bg-secondary text-muted-foreground",
          )}>
            <div className="absolute inset-y-0 left-[10%] w-px bg-current opacity-20" />
            <div className="relative grid h-[70%] max-h-32 aspect-[3/4] place-items-center rounded-r-xl rounded-l-sm border border-current/25 bg-background/25 shadow-md">
              <div className="absolute inset-y-0 left-2 border-l border-current/25" />
              <Icon className="size-7 sm:size-9" strokeWidth={1.65} />
              <div className="absolute right-2 bottom-2.5 left-5 border-t border-current/25" />
            </div>
          </div>
        )}
      </div>
    );
  }
  if (variant === "gallery") {
    const preset = isDefault ? null : choice ?? (showImage ? readNotebookPreset(src) : null);
    const showCustomImage = showImage && !preset;
    const color = preset?.color ?? "vinho";
    const onCream = color === "creme";
    const Icon = isDefault ? Bookmark : BookOpen;

    return (
      <div className={cn(galleryCoverFrameClass, compact && "px-1.5 pb-3 pt-1")}>
        <div
          className={cn(
            galleryCoverFaceClass,
            "rounded-r-2xl rounded-l-md shadow-[0_18px_28px_-10px_rgba(0,0,0,0.8)] transition-transform duration-200 group-hover:scale-[1.02]",
            showCustomImage ? "overflow-hidden border border-border bg-muted" : cn("border", coverPalette[color]),
          )}
        >
          {/* Spine shadow crease */}
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-y-0 left-0 z-20 w-3.5 border-r",
              showCustomImage
                ? "border-black/25 bg-gradient-to-r from-black/45 to-transparent"
                : onCream
                  ? "border-[#9C785C]/35 bg-gradient-to-r from-[#8A674C]/30 via-white/20 to-transparent"
                  : "border-black/35 bg-gradient-to-r from-black/35 via-white/5 to-transparent",
            )}
          />

          {/* Layered pages along right and bottom edges */}
          {!showCustomImage && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-1.5 -right-1 w-1.5 rounded-r-sm border-y border-r border-[#C4AE9A]/60 bg-[#E6D5C4]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-1 -bottom-1.5 left-2.5 h-2 rounded-b-sm border-x border-b border-[#B39B85]/60 bg-gradient-to-b from-[#DFCEBC] to-[#C8B29D]"
              />
            </>
          )}

          {/* Red ribbon bookmark tucked between pages near the spine */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-3.5 left-4 z-10 h-5 w-3 rounded-b-[2px] bg-gradient-to-b from-[#D92B3E] to-[#9E1423] shadow-sm"
            style={{ clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%)" }}
          />

          {showCustomImage ? (
            <img
              src={src}
              alt=""
              loading="lazy"
              className="size-full object-cover"
              onError={() => setFailed(src)}
            />
          ) : (
            <div aria-hidden="true" data-default-notebook-cover={isDefault || undefined} className="relative z-10 grid size-full place-items-center">
              <div className={cn(
                "grid aspect-square max-w-[60%] place-items-center border",
                compact ? "w-14 rounded-md" : "w-[4.75rem] rounded-2xl",
                onCream ? "border-[#6B2B37]/20 bg-white/25" : "border-[#F4E6E8]/20 bg-black/15",
              )}>
                {preset ? (
                  <span data-cover-symbol={preset.theme} className="size-2/3 bg-current [mask-position:center] [mask-repeat:no-repeat] [mask-size:contain]"
                    style={{ maskImage: `url("/notebook-covers/symbols/${preset.theme}.svg")` }} />
                ) : <Icon className="size-2/3" strokeWidth={1.6} />}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative grid aspect-video w-full place-items-center overflow-hidden bg-muted text-primary">
      {!showImage && (isDefault ? (
        <div aria-hidden="true" data-default-notebook-cover
          className="grid size-16 place-items-center rounded-2xl border border-primary/25 bg-background/60 text-primary shadow-sm">
          <Save className="size-9" strokeWidth={1.75} />
        </div>
      ) : (
        <BookOpen aria-hidden="true" className="size-9 opacity-70" />
      ))}
      {showImage && (
        <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover"
          onError={() => setFailed(src)} />
      )}
    </div>
  );
}

export function SavedNotebookCover({ userId, id, revision, isDefault, variant }: {
  userId: string;
  id: string;
  revision: string | null;
  isDefault: boolean;
  variant?: NotebookCoverVariant;
}) {
  const cover = useNotebookCover(userId, id, revision);
  return <NotebookCover src={cover.data} isDefault={isDefault} variant={variant} />;
}
